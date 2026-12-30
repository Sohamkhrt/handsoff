/**
 * Smart wallet (C…) accounts. Reads the signers and spending limits of accounts
 * built on OpenZeppelin's smart account, through its public getters.
 */
import { short } from "../format.ts";
import type { Level } from "./risk.ts";

export interface Rule {
  id: number;
  name: string;
  /** What the rule covers, in words. */
  covers: string;
  signers: string[];
  policies: string[];
  validUntil?: number;
}

type View = (fn: string, id?: number) => Promise<unknown>;

/** Delegated signers are addresses; external ones are a key checked by a verifier contract. */
export function signerName(signer: unknown): string {
  if (!Array.isArray(signer)) return "an unknown kind of signer";
  const [kind, address] = signer as [unknown, unknown];
  if (kind === "Delegated") return String(address);
  return `a passkey or other key checked by ${short(String(address))}`;
}

function covers(type: unknown): string {
  if (!Array.isArray(type)) return "anything";
  const [kind, target] = type as [unknown, unknown];
  if (kind === "CallContract") return `calls to ${short(String(target))} only`;
  if (kind === "Default") return "anything";
  return "creating contracts only";
}

/** Rule ids are never reused, so removed rules leave gaps to step over. */
const MAX_ID = 40;

export async function readRules(view: View): Promise<Rule[] | undefined> {
  let count: number;
  try {
    count = Number(await view("get_context_rules_count"));
  } catch {
    return undefined; // A different kind of smart wallet.
  }
  const rules: Rule[] = [];
  for (let id = 0; id < MAX_ID && rules.length < count; id++) {
    try {
      const raw = (await view("get_context_rule", id)) as {
        name: string;
        context_type: unknown;
        signers: unknown[];
        policies: string[];
        valid_until?: number;
      };
      rules.push({
        id,
        name: raw.name,
        covers: covers(raw.context_type),
        signers: raw.signers.map(signerName),
        policies: raw.policies,
        validUntil: raw.valid_until,
      });
    } catch {
      continue;
    }
  }
  return rules;
}

export function ruleRisk(rule: Rule): { level: Level; reason: string } {
  const everything = rule.covers === "anything";
  if (everything && !rule.policies.length && rule.signers.length === 1) return { level: "medium", reason: "One signer can do anything, with no limit" };
  if (everything && !rule.policies.length) return { level: "medium", reason: "All signers are needed for anything, with no other limit" };
  if (rule.policies.length) return { level: "low", reason: "Extra conditions apply, such as a threshold or spending limit" };
  return { level: "low", reason: "Only covers one kind of action" };
}
