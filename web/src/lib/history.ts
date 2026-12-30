/**
 * Reads an account's own past operations from Horizon. This reaches much further
 * back than contract events: every approval the owner signed is in an operation,
 * either as the call itself or nested inside another call's authorization.
 */
import { Address, TransactionBuilder, scValToNative, xdr } from "@stellar/stellar-sdk";
import { short } from "../format.ts";
import type { Pair } from "./approvals.ts";
import { decodeAuth, type Invocation } from "./invocation.ts";

export interface HorizonOperation {
  id: string;
  type: string;
  created_at: string;
  transaction_hash: string;
  transaction_successful?: boolean;
  source_account: string;
  transaction?: { envelope_xdr?: string };
  parameters?: { type: string; value: string }[];
  signer_key?: string;
  signer_weight?: number;
  master_key_weight?: number;
  low_threshold?: number;
  med_threshold?: number;
  high_threshold?: number;
  asset_code?: string;
  asset_type?: string;
  limit?: string;
  from?: string;
  to?: string;
  amount?: string;
  starting_balance?: string;
  funder?: string;
  account?: string;
  into?: string;
}

export interface Grant extends Pair {
  /** Zero means the approval was taken back. */
  amount: bigint;
  liveUntil?: number;
  date: string;
  hash: string;
}

export interface Change {
  date: string;
  hash: string;
  kind: "approve" | "revoke" | "key-added" | "key-removed" | "rules" | "asset-added" | "asset-removed";
  text: string;
}

export interface Payment {
  date: string;
  hash: string;
  direction: "in" | "out";
  other: string;
  amount: number;
  asset: string;
}

export interface Past {
  grants: Grant[];
  changes: Change[];
  payments: Payment[];
  /** True when there were no older operations left to read. */
  complete: boolean;
  /** Date of the oldest operation read. */
  since?: string;
}

function grantOf(token: string, args: unknown[], owner: string) {
  const [from, spender, amount, until] = args;
  if (from !== owner || typeof spender !== "string" || typeof amount !== "bigint") return undefined;
  return { token, spender, amount, liveUntil: typeof until === "number" ? until : undefined };
}

/** Every `approve` by this owner in one operation, direct or nested. */
export function approvalsIn(op: HorizonOperation, owner: string, passphrase: string) {
  if (op.type !== "invoke_host_function") return [];
  const found = new Map<string, NonNullable<ReturnType<typeof grantOf>>>();
  const add = (grant: ReturnType<typeof grantOf>) => grant && found.set(`${grant.token}:${grant.spender}:${grant.amount}`, grant);
  const walk = (call: Invocation) => {
    if (call.fn === "approve" && call.args.length === 4) add(grantOf(call.contract, call.args, owner));
    call.subs.forEach(walk);
  };
  // Histories hold whatever any contract was asked to do, so unknown shapes are skipped.
  try {
    const [contract, fn, ...args] = (op.parameters ?? []).map((p) => scValToNative(xdr.ScVal.fromXDR(p.value, "base64")));
    if (fn === "approve" && args.length === 4) add(grantOf(String(contract), args, owner));
  } catch {
    // Not a plain contract call.
  }
  try {
    const tx = TransactionBuilder.fromXDR(op.transaction?.envelope_xdr ?? "", passphrase);
    const operations = "innerTransaction" in tx ? tx.innerTransaction.operations : tx.operations;
    for (const o of operations) {
      if (o.type !== "invokeHostFunction") continue;
      for (const { signer, call } of decodeAuth(o.auth ?? [])) {
        if ((signer ?? o.source ?? op.source_account) === owner || signer === Address.fromString(owner).toString()) walk(call);
      }
    }
  } catch {
    // The envelope could not be read; the direct call above still counts.
  }
  return [...found.values()];
}

const assetCode = (op: HorizonOperation) => (op.asset_type === "native" ? "XLM" : (op.asset_code ?? "an asset"));

/** Turns operations, newest first, into approvals, permission changes and payments. */
export function readPast(operations: HorizonOperation[], owner: string, passphrase: string, complete: boolean): Past {
  const past: Past = { grants: [], changes: [], payments: [], complete, since: operations.at(-1)?.created_at };
  for (const op of operations) {
    if (op.transaction_successful === false) continue;
    const at = { date: op.created_at, hash: op.transaction_hash };
    const change = (kind: Change["kind"], text: string) => past.changes.push({ ...at, kind, text });
    const payment = (direction: Payment["direction"], other: string | undefined, amount: string | undefined, asset: string) => {
      if (other && other !== owner) past.payments.push({ ...at, direction, other, amount: Number(amount ?? 0), asset });
    };

    for (const g of approvalsIn(op, owner, passphrase)) {
      past.grants.push({ ...g, ...at });
      change(g.amount > 0n ? "approve" : "revoke", `${g.amount > 0n ? "Approved" : "Removed"} ${short(g.spender)} for token ${short(g.token)}`);
    }

    if (op.type === "payment" || op.type.startsWith("path_payment")) {
      if (op.from === owner) payment("out", op.to, op.amount, assetCode(op));
      else if (op.to === owner) payment("in", op.from, op.amount, assetCode(op));
    } else if (op.type === "create_account") {
      if (op.funder === owner) payment("out", op.account, op.starting_balance, "XLM");
      else if (op.account === owner) payment("in", op.funder, op.starting_balance, "XLM");
    }

    if (op.source_account !== owner) continue;
    if (op.type === "set_options") {
      if (op.signer_key) {
        if (op.signer_weight) change("key-added", `Added signing key ${short(op.signer_key)} with weight ${op.signer_weight}`);
        else change("key-removed", `Removed signing key ${short(op.signer_key)}`);
      }
      if (op.master_key_weight !== undefined) change("rules", `Set your own key's weight to ${op.master_key_weight}`);
      const levels = [op.low_threshold, op.med_threshold, op.high_threshold];
      if (levels.some((l) => l !== undefined)) change("rules", `Changed signing thresholds to ${levels.map((l) => l ?? "same").join(" / ")}`);
    } else if (op.type === "change_trust") {
      const added = Number(op.limit) > 0;
      change(added ? "asset-added" : "asset-removed", `${added ? "Started" : "Stopped"} holding ${assetCode(op)}`);
    }
  }
  return past;
}

const PAGE = 200;

export async function fetchPast(horizonUrl: string, owner: string, passphrase: string, pages = 5): Promise<Past> {
  const operations: HorizonOperation[] = [];
  let url: string | undefined = `${horizonUrl}/accounts/${owner}/operations?order=desc&limit=${PAGE}&join=transactions`;
  let complete = false;
  for (let i = 0; i < pages && url; i++) {
    const res = await fetch(url);
    if (res.status === 404) return readPast([], owner, passphrase, true);
    if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
    const body = (await res.json()) as { _links: { next: { href: string } }; _embedded: { records: HorizonOperation[] } };
    operations.push(...body._embedded.records);
    complete = body._embedded.records.length < PAGE;
    url = complete ? undefined : body._links.next.href;
  }
  return readPast(operations, owner, passphrase, complete);
}
