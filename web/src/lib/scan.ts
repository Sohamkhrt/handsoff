/** One whole check of an account, for callers that only want the answer. */
import { StrKey } from "@stellar/stellar-sdk";
import { confirm, mergeCandidates, recentCandidates, type Candidate, type Pair } from "./approvals.ts";
import type { Chain } from "./chain.ts";
import type { Network } from "./config.ts";
import { appName, type Directory } from "./directory.ts";
import { fetchPast } from "./history.ts";
import { approvalItem, assetItem, ruleItem, signerItem } from "./items.ts";
import { assetPowers, extraSigners } from "./powers.ts";
import { grade, score, worstCase, type Grade, type Item } from "./score.ts";

export interface Report {
  address: string;
  network: Network["id"];
  checked: string;
  score: number;
  verdict: Grade;
  worstCase: string;
  items: Item[];
  /** What could not be checked, so a gap is never read as "safe". */
  gaps: string[];
}

export const isAddress = (address: string) => StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address);

export interface ScanOptions {
  known?: Pair[];
  directory?: Directory;
  /** Skip the long list of known apps, for a quick answer. */
  quick?: boolean;
}

export async function scan(chain: Chain, network: Network, address: string, options: ScanOptions = {}): Promise<Report> {
  if (!isAddress(address)) throw new Error("That is not a Stellar account or contract address.");
  const gaps: string[] = [];
  const contract = address.startsWith("C");
  const items: Item[] = [];

  const candidates: Candidate[] = [];
  try {
    candidates.push(...(await recentCandidates(chain.events, address)).candidates);
  } catch {
    gaps.push("Recent activity could not be searched.");
  }
  if (!contract) {
    try {
      const past = await fetchPast(network.horizonUrl, address, network.passphrase);
      candidates.push(...past.grants.map((g): Candidate => ({ token: g.token, spender: g.spender, liveUntil: g.liveUntil, source: "history" })));
      if (!past.complete) gaps.push("Only the newest part of the account's history was read.");
    } catch {
      gaps.push("The account's history could not be read.");
    }
  }
  if (!options.quick) candidates.push(...(options.known ?? []).map((p): Candidate => ({ ...p, source: "known" })));
  else gaps.push("The list of known apps was not checked.");

  const { approvals, failed } = await confirm(mergeCandidates(candidates), (p) => chain.readAllowance(address, p), network.concurrency);
  if (failed.length) gaps.push(`${failed.length} approvals could not be checked.`);
  for (const a of approvals) {
    const info = await chain.tokenInfo(address, a.token).catch(() => undefined);
    items.push(approvalItem(a, info, appName(options.directory, network.id, a.spender)));
  }

  if (contract) {
    const rules = await chain.smartRules(address);
    if (rules) items.push(...rules.map(ruleItem));
    else gaps.push("This smart wallet's signers could not be read.");
  } else {
    const account = await chain.loadAccount(address);
    items.push(...extraSigners(account).map(signerItem));
    items.push(...(await assetPowers(account, chain.issuerFlags)).map(assetItem));
  }

  const verdict = grade(items);
  return {
    address,
    network: network.id,
    checked: new Date().toISOString(),
    score: score(items),
    verdict: verdict === "SAFE" && gaps.length ? "CAREFUL" : verdict,
    worstCase: worstCase(items),
    items,
    gaps,
  };
}
