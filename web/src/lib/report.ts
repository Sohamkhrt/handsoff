/** The written report, and what changed since the last time this account was checked. */
import { grade, score, worstCase, type Item } from "./score.ts";

export function reportText(address: string, network: string, items: Item[], date: string): string {
  const lines = items.map((i) => `- [${i.level.toUpperCase()}] ${i.title}. ${i.reason}.`);
  return [
    `HandsOff report for ${address} (${network}), ${date}`,
    `Score ${score(items)}/100: ${grade(items)}`,
    worstCase(items),
    "",
    ...(lines.length ? lines : ["No approvals, extra keys or issuer powers found."]),
    "",
    "Older approvals for apps HandsOff does not know about may be missing.",
  ].join("\n");
}

export interface Saved {
  date: string;
  score: number;
  ids: string[];
}

export function compare(before: Saved, items: Item[]): string {
  const now = new Set(items.map((i) => i.id));
  const then = new Set(before.ids);
  const added = [...now].filter((id) => !then.has(id)).length;
  const gone = [...then].filter((id) => !now.has(id)).length;
  const change = added || gone ? `${added} new, ${gone} gone` : "nothing has changed";
  return `Since your check on ${before.date}: ${change}. Score ${before.score} then, ${score(items)} now.`;
}
