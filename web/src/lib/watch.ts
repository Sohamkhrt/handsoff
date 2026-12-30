/** Remembers watched wallets and what they looked like, only in this browser. */
import type { Level } from "./risk.ts";
import type { Item } from "./score.ts";

export interface Seen {
  id: string;
  kind: Item["kind"];
  level: Level;
  title: string;
}

export interface Watched {
  address: string;
  network: "testnet" | "mainnet";
  label: string;
  checked?: string;
  score?: number;
  items?: Seen[];
}

export interface Difference {
  added: Seen[];
  removed: Seen[];
}

export function difference(before: Seen[], after: Seen[]): Difference {
  const ids = (list: Seen[]) => new Set(list.map((s) => `${s.kind}:${s.id}`));
  const old = ids(before);
  const now = ids(after);
  return { added: after.filter((s) => !old.has(`${s.kind}:${s.id}`)), removed: before.filter((s) => !now.has(`${s.kind}:${s.id}`)) };
}

export const seen = (items: Item[]): Seen[] => items.map(({ id, kind, level, title }) => ({ id, kind, level, title }));
