import { StrKey } from "@stellar/stellar-sdk";
import { formatAmount, short } from "./format.ts";
import { confirm, confirmInBatches, mergeCandidates, pairKey, recentCandidates, type Approval, type Candidate, type Pair } from "./lib/approvals.ts";
import * as chain from "./lib/chain.ts";
import { EXPLORER_TX, REVOKE_BATCH_SIZE } from "./lib/config.ts";
import { assetPowers, extraSigners, type Signer } from "./lib/powers.ts";
import { connect, sign } from "./wallet.ts";

const contractId: string | undefined = import.meta.env.VITE_REVOKE_CONTRACT_ID;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const addressInput = $<HTMLInputElement>("address");
const revokeButton = $<HTMLButtonElement>("revoke");

/** The connected wallet, if any. Changes are only offered for this account. */
let wallet: string | undefined;
let viewing = "";
let approvals: Approval[] = [];
const selected = new Set<string>();
/** Bumped on every new lookup so that slow, older lookups are discarded. */
let lookup = 0;

/** Token names and asset codes come from strangers, so text is never parsed as HTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function row(title: string, detail: string, warning?: string, ...controls: HTMLElement[]): HTMLLIElement {
  const li = el("li");
  const body = el("div");
  body.append(el("div", title), el("small", detail));
  if (warning) body.append(el("div", warning, "warn"));
  li.append(body, ...controls);
  return li;
}

function status(message: string, hash?: string) {
  const node = $("status");
  node.textContent = message;
  if (hash) {
    const link = el("a", " View transaction");
    link.href = EXPLORER_TX + hash;
    link.target = "_blank";
    link.rel = "noreferrer";
    node.append(link);
  }
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const canChange = () => wallet !== undefined && wallet === viewing;

async function renderApprovals(current: number) {
  const list = $("approvals");
  const items = await Promise.all(
    approvals.map(async (a) => {
      const info = await chain.tokenInfo(viewing, a.token).catch(() => undefined);
      const amount = info ? formatAmount(a.amount, info.decimals) : `${a.amount} (smallest units)`;
      const box = el("input");
      box.type = "checkbox";
      box.checked = selected.has(pairKey(a));
      box.disabled = !canChange() || !contractId;
      box.setAttribute("aria-label", `Select approval for ${short(a.spender)}`);
      box.addEventListener("change", () => {
        if (box.checked) selected.add(pairKey(a));
        else selected.delete(pairKey(a));
        updateRevokeButton();
      });
      const li = row(
        `${short(a.spender)} can spend ${amount} ${info?.symbol ?? "of an unnamed token"}`,
        `App ${a.spender} · token ${a.token}`,
        amount === "Unlimited" ? "No limit on the amount" : undefined,
      );
      li.prepend(box);
      return li;
    }),
  );
  if (current !== lookup) return;
  list.replaceChildren(...(items.length ? items : [row("No active approvals found", "See the coverage note above.")]));
  updateRevokeButton();
}

function updateRevokeButton() {
  revokeButton.disabled = selected.size === 0 || !canChange() || !contractId;
  revokeButton.textContent = !canChange()
    ? "Connect this wallet to revoke"
    : selected.size > REVOKE_BATCH_SIZE
      ? `Revoke the first ${REVOKE_BATCH_SIZE} selected`
      : "Revoke selected";
}

async function knownPairs(): Promise<Pair[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}known-grants.json`);
  return res.ok ? ((await res.json()) as Pair[]) : [];
}

async function loadApprovals(owner: string, current: number) {
  const coverage = $("coverage");
  coverage.textContent = "Searching the last few days of activity…";
  $("approvals").replaceChildren();
  const read = (p: Pair) => chain.readAllowance(owner, p);

  const recent = await recentCandidates(chain.events, owner);
  const first = await confirm(recent.candidates, read);
  if (current !== lookup) return;
  approvals = first.approvals;
  await renderApprovals(current);

  const known: Candidate[] = (await knownPairs()).map((p) => ({ ...p, source: "known" }));
  const extra = mergeCandidates(recent.candidates, known).slice(recent.candidates.length);
  coverage.textContent = `Checking ${extra.length} known apps for older approvals…`;
  const progress = (done: number) => {
    if (current === lookup) coverage.textContent = `Checked ${done} of ${extra.length} known apps for older approvals…`;
  };
  // With the contract deployed, many allowances are read per request.
  const second = contractId
    ? await confirmInBatches(extra, (pairs) => chain.readAllowances(contractId, owner, pairs), read, 20, progress)
    : await confirm(extra, read);
  if (current !== lookup) return;
  approvals = mergeCandidates(approvals, second.approvals) as Approval[];
  await renderApprovals(current);

  const failed = first.failed.length + second.failed.length;
  coverage.textContent =
    `Searched activity since ledger ${recent.fromLedger} (about 7 days)` +
    `${recent.complete ? "" : ", but not all of it"}. Older approvals only show if the app is one of ` +
    `${known.length} on our list or you add it below, so this list may be incomplete.` +
    (failed ? ` ${failed} could not be checked.` : "");
}

async function loadAccountPowers(owner: string, current: number) {
  const signers = $("signers");
  const assets = $("assets");
  signers.replaceChildren(row("Loading…", ""));
  assets.replaceChildren(row("Loading…", ""));
  try {
    const account = await chain.loadAccount(owner);
    const powers = await assetPowers(account, chain.issuerFlags);
    if (current !== lookup) return;

    const signerRows = extraSigners(account).map((s) => {
      const remove = el("button", "Remove");
      remove.disabled = !canChange();
      remove.addEventListener("click", () => removeSigner(s));
      return row(
        short(s.key),
        `${s.key} · weight ${s.weight}`,
        s.canPayAlone ? "Can move your funds on its own" : undefined,
        remove,
      );
    });
    signers.replaceChildren(...(signerRows.length ? signerRows : [row("None", "Only your own key can sign.")]));

    const assetRows = powers.map((p) => {
      const can = [p.canFreeze && "freeze", p.canClawBack && "take back"].filter(Boolean).join(" and ");
      return row(
        `${p.balance} ${p.code}`,
        `Issuer ${p.issuer}`,
        p.frozen ? "Currently frozen" : `The issuer can ${can} this`,
      );
    });
    assets.replaceChildren(...(assetRows.length ? assetRows : [row("None", "No issuer can freeze or take back what you hold.")]));
  } catch (e) {
    if (current !== lookup) return;
    signers.replaceChildren(row("Could not load this account", errorText(e)));
    assets.replaceChildren(row("Could not load this account", errorText(e)));
  }
}

async function check(owner: string, keepStatus = false) {
  if (!StrKey.isValidEd25519PublicKey(owner)) {
    status("Enter an account address that starts with G.");
    return;
  }
  const current = ++lookup;
  viewing = owner;
  approvals = [];
  selected.clear();
  if (!keepStatus) status("");
  $("results").hidden = false;
  updateRevokeButton();
  await Promise.all([
    loadAccountPowers(owner, current),
    loadApprovals(owner, current).catch((e) => {
      if (current === lookup) $("coverage").textContent = `Could not finish the search: ${errorText(e)}`;
    }),
  ]);
}

async function change(action: () => Promise<string>, done: string) {
  status("Waiting for your wallet and the network…");
  revokeButton.disabled = true;
  try {
    const hash = await action();
    // Report success first: the re-check of older approvals takes a while.
    status(done, hash);
    await check(viewing, true);
  } catch (e) {
    status(errorText(e));
    updateRevokeButton();
  }
}

function removeSigner(signer: Signer) {
  const owner = viewing;
  return change(() => chain.removeSigner(owner, signer, (x) => sign(owner, x)), "Key removed.");
}

revokeButton.addEventListener("click", () => {
  const owner = viewing;
  const pairs = approvals.filter((a) => selected.has(pairKey(a))).slice(0, REVOKE_BATCH_SIZE);
  if (!contractId || pairs.length === 0) return;
  void change(() => chain.revokeApprovals(contractId, owner, pairs, (x) => sign(owner, x)), "Access revoked.");
});

$("lookup").addEventListener("submit", (event) => {
  event.preventDefault();
  void check(addressInput.value.trim());
});

$("connect").addEventListener("click", async () => {
  try {
    wallet = await connect();
    addressInput.value = wallet;
    await check(wallet);
  } catch (e) {
    status(`Wallet not connected: ${errorText(e)}`);
  }
});

$("manual").addEventListener("submit", async (event) => {
  event.preventDefault();
  const pair = {
    token: $<HTMLInputElement>("token").value.trim(),
    spender: $<HTMLInputElement>("spender").value.trim(),
  };
  const current = lookup;
  const result = await confirm([{ ...pair, source: "manual" }], (p) => chain.readAllowance(viewing, p));
  if (current !== lookup) return;
  if (result.failed.length) status("Could not check that token. Verify both addresses.");
  else if (!result.approvals.length) status("That app has no active approval for this token.");
  else {
    approvals = mergeCandidates(approvals, result.approvals) as Approval[];
    await renderApprovals(current);
    status("Found it and added it to the list.");
  }
});
