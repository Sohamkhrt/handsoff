/** Check who you are about to pay, or a website before you connect to it. */
import { StrKey } from "@stellar/stellar-sdk";
import { $, fill, setUpTabs } from "./dom.ts";
import { directory } from "./directory.ts";
import { noteRow } from "./health-view.ts";
import { short } from "./format.ts";
import { createChain } from "./lib/chain.ts";
import { NETWORKS } from "./lib/config.ts";
import { fetchPast, type Payment } from "./lib/history.ts";
import { recipientNotes, type Recipient } from "./lib/recipient.ts";
import { hostOf, siteNotes } from "./lib/sites.ts";
import { resolveName } from "./lib/toml.ts";

async function recipient(address: string, horizon: string, passphrase: string): Promise<Recipient> {
  const res = await fetch(`${horizon}/accounts/${address}`);
  if (res.status === 404) return { address, exists: false, memoRequired: false };
  if (!res.ok) throw new Error("The network could not be reached.");
  const account = (await res.json()) as { data?: Record<string, string> };
  // The first operation on an account is the one that created it.
  const first = await fetch(`${horizon}/accounts/${address}/operations?order=asc&limit=1`)
    .then((r) => r.json() as Promise<{ _embedded: { records: { created_at: string }[] } }>)
    .catch(() => undefined);
  return { address, exists: true, memoRequired: account.data?.["config.memo_required"] === "MQ==", createdAt: first?._embedded.records[0]?.created_at };
}

async function checkRecipient() {
  const status = $("pay-status");
  const list = $("pay-findings");
  const network = NETWORKS[$<HTMLSelectElement>("pay-network").value === "mainnet" ? "mainnet" : "testnet"];
  const typed = $<HTMLInputElement>("pay-to").value.trim();
  const from = $<HTMLInputElement>("pay-from").value.trim();
  list.replaceChildren();
  status.textContent = "Checking…";
  try {
    let address = typed;
    let memo: string | undefined;
    if (typed.includes("*")) ({ address, memo } = await resolveName(typed));
    if (!StrKey.isValidEd25519PublicKey(address)) throw new Error("That is not a valid account address. A single wrong character breaks it, so copy it again.");
    let payments: Payment[] | undefined;
    if (from) {
      if (!StrKey.isValidEd25519PublicKey(from)) throw new Error("Your own address is not valid.");
      payments = (await fetchPast(network.horizonUrl, from, network.passphrase, 3)).payments;
    }
    const to = await recipient(address, network.horizonUrl, network.passphrase);
    const notes = recipientNotes(to, payments);
    if (memo) notes.unshift({ level: "medium", title: `Include the memo ${memo}`, detail: "The Stellar name asks for it." });
    fill(list, notes.map(noteRow), "No warnings. Still check the address with the person you are paying.");
    status.textContent = typed === address ? `Checked ${short(address)}.` : `${typed} is ${address}.`;
  } catch (e) {
    status.textContent = e instanceof Error ? e.message : String(e);
  }
}

/** StellarExpert keeps a list of domains reported as unsafe. `undefined` means it could not be asked. */
async function isBlocked(host: string): Promise<boolean | undefined> {
  try {
    const res = await fetch(`https://api.stellar.expert/explorer/directory/blocked-domains/${encodeURIComponent(host)}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { blocked?: boolean };
    return typeof body.blocked === "boolean" ? body.blocked : undefined;
  } catch {
    return undefined;
  }
}

async function checkSite() {
  const status = $("site-status");
  const host = hostOf($<HTMLInputElement>("site").value);
  $("site-findings").replaceChildren();
  if (!host) {
    status.textContent = "Type a website address, such as example.com.";
    return;
  }
  status.textContent = "Checking…";
  const [{ sites }, blocked] = await Promise.all([directory(), isBlocked(host)]);
  fill($("site-findings"), siteNotes(host, sites, blocked).map(noteRow), "No warnings found.");
  status.textContent = `Checked ${host}.`;
}

export function setUpSend() {
  setUpTabs(document.querySelector<HTMLElement>("#inspect-page .tabs")!);
  $("pay-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void checkRecipient();
  });
  $("site-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void checkSite();
  });
}
