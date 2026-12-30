/** Turns the permissions found into a score, a grade and a worst case. Plain rules, no guesswork. */
import type { Level } from "./risk.ts";

export interface Item {
  id: string;
  kind: "app" | "key" | "issuer";
  level: Level;
  title: string;
  reason: string;
  /** Can the owner take this one back? Issuer powers come with the asset. */
  removable: boolean;
  frozen?: boolean;
  /** For an approval: what it may take, already formatted. */
  amount?: string;
  asset?: string;
}

const COST: Record<Item["kind"], Record<Level, number>> = {
  app: { high: 30, medium: 12, low: 4 },
  key: { high: 35, medium: 12, low: 4 },
  issuer: { high: 15, medium: 5, low: 2 },
};

export function score(items: Item[]): number {
  return Math.max(0, 100 - items.reduce((sum, i) => sum + COST[i.kind][i.level], 0));
}

export type Grade = "SAFE" | "CAREFUL" | "DANGER";

/** Any high finding is danger, however good the rest looks. */
export function grade(items: Item[]): Grade {
  if (items.some((i) => i.level === "high")) return "DANGER";
  return items.some((i) => i.removable) || score(items) < 85 ? "CAREFUL" : "SAFE";
}

export function worstCase(items: Item[]): string {
  const key = items.find((i) => i.kind === "key" && i.level === "high");
  if (key) return "Someone holding that extra key could empty the whole account, without asking you.";
  const app = items.find((i) => i.kind === "app" && i.level === "high") ?? items.find((i) => i.kind === "app");
  if (app) {
    const asset = app.asset ?? "tokens";
    return app.amount === "Unlimited"
      ? `One app could take all your ${asset}, now or months from now, without asking again.`
      : `One app could take up to ${app.amount} ${asset} without asking again.`;
  }
  if (items.some((i) => i.kind === "key")) return "Another key could help sign payments from your account.";
  if (items.some((i) => i.kind === "issuer")) return "An asset's issuer could freeze it or take it back.";
  return "Nothing we found lets anyone else move your money.";
}
