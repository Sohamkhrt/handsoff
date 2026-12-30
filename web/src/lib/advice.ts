/** The findings as a short, plain list of what to do, most urgent first. */
import type { Item } from "./score.ts";

export function nextSteps(items: Item[], canChange: boolean): string[] {
  const steps: string[] = [];
  const count = (kind: Item["kind"], high: boolean) => items.filter((i) => i.kind === kind && i.removable && (i.level === "high") === high).length;
  const n = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`;
  const keys = count("key", true);
  if (keys) steps.push(`Remove ${n(keys, "key that", "keys that")} can move your money alone, unless you added it yourself.`);
  const unlimited = count("app", true);
  if (unlimited) steps.push(`Remove ${n(unlimited, "approval", "approvals")} with no spending limit.`);
  const other = count("app", false);
  if (other) steps.push(`Look at ${n(other, "other approval", "other approvals")} and remove the ones for apps you no longer use.`);
  const minor = count("key", false);
  if (minor) steps.push(`Check you recognise ${n(minor, "other signing key", "other signing keys")}.`);
  if (items.some((i) => i.frozen)) steps.push("An asset of yours is frozen. Only its issuer can unfreeze it, so contact them.");
  else if (items.some((i) => i.kind === "issuer")) steps.push("Some assets can be frozen or taken back. If that worries you, swap or return them.");
  if (items.some((i) => i.kind === "key" && !i.removable)) steps.push("Change your smart wallet's signing rules in the wallet that made it.");
  if (!steps.length) steps.push("Nothing to do today. Check again after you use a new app.");
  else if (!canChange && items.some((i) => i.removable)) steps.push("To remove access here, connect this wallet on testnet.");
  return steps;
}
