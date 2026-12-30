/** Checks an address before money is sent to it. */
import { short } from "../format.ts";
import type { Payment } from "./history.ts";
import type { Note } from "./health.ts";

/** Same start and end as a different address: how address poisoning tries to fool the eye. */
export function resembles(a: string, b: string): boolean {
  if (a === b) return false;
  return (a.slice(0, 4) === b.slice(0, 4) && a.slice(-4) === b.slice(-4)) || a.slice(0, 7) === b.slice(0, 7) || a.slice(-6) === b.slice(-6);
}

/** Addresses you have paid that the one you typed imitates. */
export function lookalikes(address: string, payments: Payment[]): string[] {
  const paid = new Set(payments.filter((p) => p.direction === "out").map((p) => p.other));
  return paid.has(address) ? [] : [...paid].filter((other) => resembles(address, other));
}

/** Tiny incoming payments from an address that resembles one you pay. */
export function poisoners(payments: Payment[]): { fake: string; real: string }[] {
  const paid = [...new Set(payments.filter((p) => p.direction === "out").map((p) => p.other))];
  const found = new Map<string, string>();
  for (const p of payments) {
    if (p.direction !== "in" || p.amount >= 1 || paid.includes(p.other)) continue;
    const real = paid.find((other) => resembles(p.other, other));
    if (real) found.set(p.other, real);
  }
  return [...found].map(([fake, real]) => ({ fake, real }));
}

export interface Recipient {
  address: string;
  exists: boolean;
  memoRequired: boolean;
  /** When the account was created, if its history could be read. */
  createdAt?: string;
}

export function recipientNotes(to: Recipient, payments: Payment[] | undefined, now = Date.now()): Note[] {
  const notes: Note[] = [];
  const add = (level: Note["level"], title: string, detail: string) => notes.push({ level, title, detail });
  if (payments) {
    const similar = lookalikes(to.address, payments);
    if (similar.length) {
      add("high", "This looks like an address you pay, but is different", `You have paid ${similar.join(" and ")}. Compare every character.`);
    } else if (payments.some((p) => p.direction === "out" && p.other === to.address)) {
      add("low", "You have paid this address before", short(to.address));
    } else {
      add("medium", "You have not paid this address before", "Check it with the person you mean to pay, through a different channel.");
    }
  }
  if (!to.exists) add("medium", "This account does not exist yet", "Only a payment of XLM large enough to open it will work. Check for typing mistakes.");
  else if (to.createdAt && now - Date.parse(to.createdAt) < 7 * 86_400_000) {
    add("medium", "This account is less than a week old", "New accounts are common in scams.");
  }
  if (to.memoRequired) add("high", "This recipient requires a memo", "Without the right memo your money may not be credited. Ask them for it.");
  return notes;
}
