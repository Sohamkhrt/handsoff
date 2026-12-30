/**
 * Finds the token allowances an account has granted.
 *
 * Allowances cannot be listed on-chain, so candidates come from several places and
 * each one is then confirmed with the token's `allowance()` function.
 */

export interface Pair {
  token: string;
  spender: string;
}

export type Source = "recent" | "history" | "known" | "manual";

export interface Candidate extends Pair {
  source: Source;
  /** Ledger after which the allowance expires, when an approve event told us. */
  liveUntil?: number;
}

export interface Approval extends Candidate {
  amount: bigint;
}

/** An `approve` event, already decoded from XDR. */
export interface ApproveEvent {
  token: string;
  from: string;
  spender: string;
  liveUntil?: number;
}

export interface EventPage {
  events: ApproveEvent[];
  cursor: string;
}

export interface EventSource {
  ledgerRange(): Promise<{ oldest: number; latest: number }>;
  approveEvents(owner: string, from: { startLedger: number } | { cursor: string }): Promise<EventPage>;
}

/** RPC cursors are "<toid>-<index>", where the high 32 bits of toid are the ledger. */
export function cursorLedger(cursor: string): number {
  return Number(BigInt(cursor.split("-")[0] ?? "0") >> 32n);
}

/** The oldest ledger moves forward while we scan, so start a little after it. */
const START_MARGIN = 50;
const MAX_PAGES = 200;

export async function recentCandidates(
  source: EventSource,
  owner: string,
): Promise<{ candidates: Candidate[]; fromLedger: number; complete: boolean }> {
  const { oldest, latest } = await source.ledgerRange();
  const fromLedger = Math.min(oldest + START_MARGIN, latest);
  const latestByPair = new Map<string, Candidate>();

  let page = await source.approveEvents(owner, { startLedger: fromLedger });
  let complete = false;
  for (let i = 0; i < MAX_PAGES; i++) {
    for (const e of page.events) {
      if (e.from !== owner) continue;
      latestByPair.set(pairKey(e), {
        token: e.token,
        spender: e.spender,
        liveUntil: e.liveUntil,
        source: "recent",
      });
    }
    if (!page.cursor || cursorLedger(page.cursor) >= latest) {
      complete = true;
      break;
    }
    const next = await source.approveEvents(owner, { cursor: page.cursor });
    if (next.cursor === page.cursor && next.events.length === 0) {
      complete = true;
      break;
    }
    page = next;
  }
  return { candidates: [...latestByPair.values()], fromLedger, complete };
}

export function pairKey(p: Pair): string {
  return `${p.token}:${p.spender}`;
}

/** Keeps the first candidate seen for each pair, so pass the best sources first. */
export function mergeCandidates(...lists: Candidate[][]): Candidate[] {
  const seen = new Map<string, Candidate>();
  for (const c of lists.flat()) {
    if (!seen.has(pairKey(c))) seen.set(pairKey(c), c);
  }
  return [...seen.values()];
}

/**
 * Reads allowances in groups. `readBatch` answers `null` for a token that did
 * not respond; if a whole group fails, its pairs are read one at a time.
 */
export async function confirmInBatches(
  candidates: Candidate[],
  readBatch: (pairs: Pair[]) => Promise<(bigint | null)[]>,
  readAllowance: (pair: Pair) => Promise<bigint>,
  batchSize = 20,
  onProgress: (checked: number) => void = () => {},
  concurrency = 6,
): Promise<{ approvals: Approval[]; failed: Candidate[] }> {
  const approvals: Approval[] = [];
  const failed: Candidate[] = [];
  let next = 0;
  let checked = 0;
  const worker = async () => {
    while (next < candidates.length) {
      const batch = candidates.slice(next, next + batchSize);
      next += batch.length;
      const amounts = await readBatch(batch).catch(() => undefined);
      if (!amounts || amounts.length !== batch.length) {
        const single = await confirm(batch, readAllowance, 2);
        approvals.push(...single.approvals);
        failed.push(...single.failed);
      } else {
        batch.forEach((c, i) => {
          const amount = amounts[i];
          if (amount === null || amount === undefined) failed.push(c);
          else if (amount > 0n) approvals.push({ ...c, amount });
        });
      }
      onProgress((checked += batch.length));
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  approvals.sort((a, b) => pairKey(a).localeCompare(pairKey(b)));
  return { approvals, failed };
}

/**
 * Keeps only candidates whose allowance is above zero right now. Tokens that do
 * not answer are reported separately, so a failure is never shown as "safe".
 */
export async function confirm(
  candidates: Candidate[],
  readAllowance: (pair: Pair) => Promise<bigint>,
  concurrency = 6,
): Promise<{ approvals: Approval[]; failed: Candidate[] }> {
  const approvals: Approval[] = [];
  const failed: Candidate[] = [];
  const queue = [...candidates];
  const worker = async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      try {
        const amount = await readAllowance(c);
        if (amount > 0n) approvals.push({ ...c, amount });
      } catch {
        failed.push(c);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  approvals.sort((a, b) => pairKey(a).localeCompare(pairKey(b)));
  return { approvals, failed };
}
