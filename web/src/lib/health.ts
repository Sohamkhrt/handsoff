/** How the account itself is set up: who controls it, what is locked, and what is left lying around. */
import type { HorizonAccount, HorizonBalance } from "./powers.ts";

export interface AccountDetail extends HorizonAccount {
  subentry_count: number;
  num_sponsoring?: number;
  num_sponsored?: number;
  home_domain?: string;
  data?: Record<string, string>;
  flags?: { auth_required?: boolean; auth_revocable?: boolean; auth_immutable?: boolean; auth_clawback_enabled?: boolean };
}

export interface Note {
  level: "high" | "medium" | "low";
  title: string;
  detail: string;
}

export interface Offer {
  id: string;
  amount: string;
  price: string;
  selling: { asset_type: string; asset_code?: string; asset_issuer?: string };
  buying: { asset_type: string; asset_code?: string; asset_issuer?: string };
}

export interface Claimable {
  id: string;
  asset: string;
  amount: string;
  claimants: { destination: string; predicate: unknown }[];
  sponsor?: string;
}

export const assetLabel = (a: { asset_type: string; asset_code?: string }) => (a.asset_type === "native" ? "XLM" : (a.asset_code ?? "pool share"));

/** Who can do what, in words. */
export function control(account: AccountDetail): Note[] {
  const { low_threshold: low, med_threshold: med, high_threshold: high } = account.thresholds;
  const signers = account.signers.filter((s) => s.weight > 0);
  const master = account.signers.find((s) => s.key === account.account_id)?.weight ?? 0;
  const total = signers.reduce((sum, s) => sum + s.weight, 0);
  const notes: Note[] = [];
  const need = (threshold: number) => Math.max(threshold, 1);
  const alone = (threshold: number) => signers.filter((s) => s.weight >= need(threshold)).length;
  const say = (action: string, threshold: number) => {
    const who = alone(threshold);
    const detail = `Needs signing weight ${need(threshold)}. ${
      who === 0
        ? total >= need(threshold) ? "No single key can do it; keys must sign together." : "No combination of keys reaches this, so it can never be done."
        : `${who} ${who === 1 ? "key" : "keys"} can do it alone.`
    }`;
    notes.push({ level: total < need(threshold) ? "medium" : "low", title: action, detail });
  };
  if (master === 0) {
    notes.push({ level: "medium", title: "Your own key is switched off", detail: "Its weight is 0, so only other keys can sign for this account." });
  } else if (signers.length === 1) {
    notes.push({ level: "low", title: "One key controls everything", detail: "Only you can sign, which also means losing that key loses the account." });
  } else if (master >= need(high)) {
    notes.push({ level: "low", title: "Your key has full control", detail: "It can do everything on its own, including removing other keys." });
  } else {
    notes.push({ level: "medium", title: "Your key cannot act alone on everything", detail: "Some changes need another key to sign with you." });
  }
  if (signers.some((s) => s.key !== account.account_id && s.weight >= need(high))) {
    notes.push({ level: "high", title: "Another key has full control", detail: "It could remove your key and keep the account." });
  }
  say("Send money", med);
  say("Change who can sign", high);
  say("Small actions, such as bumping a sequence number", low);
  return notes;
}

const STROOP = 10_000_000;

export interface Reserves {
  locked: number;
  freeable: number;
  lines: { label: string; xlm: number; removable: number }[];
}

/** XLM the network holds back: two base reserves, plus one for each extra entry. */
export function reserves(account: AccountDetail, baseStroops: number, offers: number): Reserves {
  const base = baseStroops / STROOP;
  const extraKeys = account.signers.filter((s) => s.key !== account.account_id).length;
  const lines = account.balances.filter((b) => b.asset_type !== "native");
  const unused = unusedTrustlines(account).length;
  const data = Object.keys(account.data ?? {}).length;
  const rows = [
    { label: "The account itself", count: 2, removable: 0 },
    { label: "Assets you hold", count: lines.length, removable: unused },
    { label: "Extra signing keys", count: extraKeys, removable: extraKeys },
    { label: "Open offers", count: offers, removable: offers },
    { label: "Stored data and other entries", count: Math.max(0, account.subentry_count - lines.length - extraKeys - offers), removable: data },
    { label: "Reserves you pay for others", count: account.num_sponsoring ?? 0, removable: 0 },
    { label: "Paid for you by someone else", count: -(account.num_sponsored ?? 0), removable: 0 },
  ].filter((r) => r.count !== 0);
  return {
    locked: rows.reduce((sum, r) => sum + r.count * base, 0),
    freeable: rows.reduce((sum, r) => sum + Math.min(r.removable, r.count) * base, 0),
    lines: rows.map((r) => ({ label: r.label, xlm: r.count * base, removable: Math.max(0, Math.min(r.removable, r.count)) * base })),
  };
}

/** Trustlines holding nothing and tied up in no offer, so they can be removed. */
export function unusedTrustlines(account: HorizonAccount): HorizonBalance[] {
  return account.balances.filter((b) => {
    if (!b.asset_issuer || !b.asset_code) return false;
    const tied = b as HorizonBalance & { selling_liabilities?: string; buying_liabilities?: string };
    return Number(b.balance) === 0 && Number(tied.selling_liabilities ?? 0) === 0 && Number(tied.buying_liabilities ?? 0) === 0;
  });
}

/** What an issuer's account settings let them do to holders. */
export function issuerTraits(flags: NonNullable<AccountDetail["flags"]>): string[] {
  const traits: string[] = [];
  if (flags.auth_revocable) traits.push("can freeze balances");
  if (flags.auth_clawback_enabled) traits.push("can take balances back");
  if (flags.auth_required) traits.push("must approve each holder");
  if (flags.auth_immutable) traits.push("can never change these settings");
  return traits;
}
