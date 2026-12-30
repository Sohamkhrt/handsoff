/** The "Account health" tab: who can do what, what is locked, and what was left lying around. */
import { $, el, fill, row, stored, store } from "./dom.ts";
import { short } from "./format.ts";
import type { Chain } from "./lib/chain.ts";
import type { Network } from "./lib/config.ts";
import { assetLabel, control, issuerTraits, reserves, unusedTrustlines, type AccountDetail, type Claimable, type Note, type Offer } from "./lib/health.ts";
import type { Past } from "./lib/history.ts";
import { poisoners } from "./lib/recipient.ts";
import { ruleRisk, type Rule } from "./lib/smart.ts";
import { imitation } from "./lib/tokens.ts";
import { verifyDomain } from "./lib/toml.ts";

export const noteRow = (note: Note) => row(note.title, note.detail, { level: note.level, reason: "" });

export interface Actions {
  canChange: boolean;
  removeTrustline: (code: string, issuer: string) => void;
  cancelOffer: (offer: Offer) => void;
}

function action(text: string, actions: Actions, run: () => void) {
  const button = el("button", text);
  button.disabled = !actions.canChange;
  if (!actions.canChange) button.title = "Connect this wallet on testnet to do this";
  button.addEventListener("click", run);
  return button;
}

/** A smart wallet has signing rules instead of the classic account's settings. */
export function showRules(rules: Rule[] | undefined) {
  document.querySelectorAll<HTMLElement>(".classic").forEach((s) => (s.hidden = true));
  $("rules-section").hidden = false;
  fill($("control"), [row("This is a smart wallet", "A contract decides who can sign. Its rules are below.")], "");
  fill(
    $("rules"),
    (rules ?? []).map((rule) =>
      row(
        `${rule.name}: covers ${rule.covers}`,
        `${rule.signers.map((s) => (s.length === 56 ? short(s) : s)).join(", ")}${rule.policies.length ? ` · ${rule.policies.length} extra condition(s)` : ""}`,
        ruleRisk(rule),
      ),
    ),
    rules ? "No signing rules found." : "This kind of smart wallet cannot be read yet, so its signers are unknown.",
  );
}

export function showWarnings(past: Past) {
  const found = poisoners(past.payments);
  $("warnings-section").hidden = found.length === 0;
  fill(
    $("warnings"),
    found.map(({ fake, real }) =>
      noteRow({ level: "high", title: `${short(fake)} imitates ${short(real)}`, detail: `It sent you a tiny amount. Do not copy ${fake} from your history when you mean ${real}.` }),
    ),
    "",
  );
}

export async function showHealth(chain: Chain, network: Network, account: AccountDetail, actions: Actions, isCurrent: () => boolean) {
  document.querySelectorAll<HTMLElement>(".classic").forEach((s) => (s.hidden = false));
  $("rules-section").hidden = true;
  fill($("control"), control(account).map(noteRow), "");

  const failed: Note = { level: "medium", title: "Could not load this", detail: "Check the account again in a moment." };
  const [offers, claimables, base] = await Promise.all([
    chain.offers(account.account_id).catch(() => undefined),
    chain.claimables(account.account_id).catch(() => undefined),
    chain.baseReserve().catch(() => 5_000_000),
  ]);
  if (!isCurrent()) return;

  if (offers) {
    fill(
      $("offers"),
      offers.map((o) =>
        row(`Selling ${o.amount} ${assetLabel(o.selling)} for ${assetLabel(o.buying)}`, `Price ${o.price}. Anyone can take this until you cancel it.`, undefined, action("Cancel", actions, () => actions.cancelOffer(o))),
      ),
      "No open offers.",
    );
  } else fill($("offers"), [noteRow(failed)], "");

  if (claimables) showClaimables(claimables, account.account_id);
  else fill($("claimables"), [noteRow(failed)], "");

  const held = reserves(account, base, offers?.length ?? 0);
  $("reserve-total").textContent = `${held.locked} XLM is held back and cannot be spent. You could free about ${held.freeable} XLM.`;
  fill($("reserves"), held.lines.map((l) => row(l.label, `${l.xlm} XLM${l.removable ? `, ${l.removable} XLM can be freed` : ""}`)), "");

  await showHoldings(chain, network, account, actions, isCurrent);
}

function showClaimables(list: Claimable[], owner: string) {
  fill(
    $("claimables"),
    list.map((c) => {
      const [code] = c.asset === "native" ? ["XLM"] : c.asset.split(":");
      const conditions = JSON.stringify(c.claimants.find((a) => a.destination === owner)?.predicate) !== '{"unconditional":true}';
      return row(`${c.amount} ${code} is waiting for you`, `From ${c.sponsor ? short(c.sponsor) : "someone"}${conditions ? ", with time conditions" : ""}. Claim it in your wallet if you trust the sender.`);
    }),
    "Nothing waiting.",
  );
}

async function showHoldings(chain: Chain, network: Network, account: AccountDetail, actions: Actions, isCurrent: () => boolean) {
  const unused = new Set(unusedTrustlines(account).map((b) => `${b.asset_code}:${b.asset_issuer}`));
  const lines = account.balances.filter((b) => b.asset_issuer && b.asset_code);
  const rows = lines.map((b) => {
    const [code, issuer] = [b.asset_code!, b.asset_issuer!];
    const warning = imitation(code, issuer, network.id);
    const controls = unused.has(`${code}:${issuer}`) ? [action("Remove", actions, () => actions.removeTrustline(code, issuer))] : [];
    const li = row(`${b.balance} ${code}`, `Issuer ${issuer}`, warning && { level: warning.level, reason: warning.text }, ...controls);
    const extra = el("small", unused.has(`${code}:${issuer}`) ? "Empty and unused. Removing it frees XLM." : "", "about");
    li.querySelector("div")!.append(extra);
    return { li, extra, code, issuer };
  });
  fill($("holdings"), rows.map((r) => r.li), "You hold only XLM.");

  // Issuer details arrive one by one, and only the first twenty are looked up.
  await Promise.all(
    rows.slice(0, 20).map(async ({ extra, code, issuer }) => {
      try {
        const info = await chain.loadAccount(issuer);
        const domain = info.home_domain;
        const state = domain ? await verifyDomain(domain, code, issuer) : undefined;
        if (!isCurrent()) return;
        const site = !domain
          ? "The issuer names no website."
          : state === "verified"
            ? `${domain} confirms this asset ✓.`
            : state === "not-listed"
              ? `Claims to be from ${domain}, but that site does not list it.`
              : `Claims to be from ${domain}, which could not be reached.`;
        const traits = issuerTraits(info.flags ?? {});
        extra.textContent = [extra.textContent, site, traits.length ? `The issuer ${traits.join(", ")}.` : ""].filter(Boolean).join(" ");
      } catch {
        // Leave the row as it is.
      }
    }),
  );
}

/** Keys the owner has said are theirs, so that new ones stand out. */
export const knownKeys = {
  has: (owner: string, key: string) => stored<string[]>(`handsoff:keys:${owner}`, []).includes(key),
  toggle(owner: string, key: string) {
    const list = stored<string[]>(`handsoff:keys:${owner}`, []);
    store(`handsoff:keys:${owner}`, list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);
  },
};
