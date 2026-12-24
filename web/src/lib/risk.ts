/** Plain rules that rank each permission by how much could be lost through it. */
import type { AssetPower, Signer } from "./powers.ts";

export type Level = "high" | "medium" | "low";

export interface Risk {
  level: Level;
  reason: string;
}

export function approvalRisk(spender: string, unlimited: boolean): Risk {
  // A "G…" spender is a plain key: whoever holds it can spend, with no program limiting when.
  const person = spender.startsWith("G");
  if (unlimited) return { level: "high", reason: "No limit on the amount" };
  if (person) return { level: "medium", reason: "Approved to a single account, not an app's contract" };
  return { level: "low", reason: "Limited amount, approved to a contract" };
}

export function signerRisk(signer: Signer): Risk {
  return signer.canPayAlone
    ? { level: "high", reason: "Can move your funds on its own" }
    : { level: "medium", reason: "Can help sign for your account" };
}

export function assetRisk(power: AssetPower): Risk {
  if (power.frozen) return { level: "high", reason: "Currently frozen" };
  if (power.canClawBack) {
    const can = power.canFreeze ? "freeze and take back" : "take back";
    return { level: "medium", reason: `The issuer can ${can} this` };
  }
  return { level: "low", reason: "The issuer can freeze this" };
}

const SECONDS_PER_LEDGER = 5;

/** Rough time left on an approval, from its expiry ledger. */
export function expiresIn(liveUntil: number, latestLedger: number): string {
  const days = Math.floor(((liveUntil - latestLedger) * SECONDS_PER_LEDGER) / 86_400);
  if (days < 1) return "expires within a day";
  return `expires in about ${days} ${days === 1 ? "day" : "days"}`;
}

/**
 * One line telling the owner what to deal with first. Only signers and approvals
 * can be removed, so asset powers are never what to "fix".
 */
export function summarize(approvals: Level[], signers: Level[]): { level: Level; text: string } {
  const count = (levels: Level[], level: Level) => levels.filter((l) => l === level).length;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  if (count(signers, "high")) {
    const n = count(signers, "high");
    return { level: "high", text: `Fix this first: ${plural(n, "other key")} can move your funds alone.` };
  }
  if (count(approvals, "high")) {
    const n = count(approvals, "high");
    return { level: "high", text: `Fix this first: ${plural(n, "approval")} with no spending limit.` };
  }
  const rest = approvals.length + signers.length;
  if (rest) return { level: "medium", text: `Nothing urgent. Review the ${plural(rest, "permission")} below.` };
  return { level: "low", text: "Found no approvals or extra keys to remove." };
}
