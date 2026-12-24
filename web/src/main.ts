import { StrKey } from "@stellar/stellar-sdk";
import { formatAmount, isUnlimited, short } from "./format.ts";
import { confirm, confirmInBatches, mergeCandidates, pairKey, recentCandidates, type Approval, type Candidate, type Pair } from "./lib/approvals.ts";
import { createChain } from "./lib/chain.ts";
import { EXAMPLE_ACCOUNT, NETWORKS, REVOKE_BATCH_SIZE, type NetworkId } from "./lib/config.ts";
import { assetPowers, extraSigners, type Signer } from "./lib/powers.ts";
import { approvalRisk, assetRisk, expiresIn, signerRisk, summarize, type Level, type Risk } from "./lib/risk.ts";
import { connect, sign } from "./wallet.ts";

const testnetContract: string | undefined = import.meta.env.VITE_REVOKE_CONTRACT_ID;

let network = NETWORKS.testnet;
let chain = createChain(network);
/** The batch contract exists on testnet only. */
let contractId = testnetContract;
/** Levels found by the current lookup; `undefined` until that part has loaded. */
let approvalLevels: Level[] | undefined;
let signerLevels: Level[] | undefined;
let latestLedger = 0;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const addressInput = $<HTMLInputElement>("address");
const revokeButton = $<HTMLButtonElement>("revoke");
const networkSelect = $<HTMLSelectElement>("network");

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

function row(title: string, detail: string, risk?: Risk, ...controls: HTMLElement[]): HTMLLIElement {
  const li = el("li");
  const body = el("div");
  body.append(el("div", title), el("small", detail));
  if (risk) {
    const line = el("div");
    line.append(el("span", risk.level, `badge ${risk.level}`), el("small", risk.reason));
    body.append(line);
  }
  li.append(body, ...controls);
  return li;
}

function status(message: string, hash?: string) {
  const node = $("status");
  node.textContent = message;
  if (hash) {
    const link = el("a", " View transaction");
    link.href = network.explorerTx + hash;
    link.target = "_blank";
    link.rel = "noreferrer";
    node.append(link);
  }
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const canChange = () => network.writable && wallet !== undefined && wallet === viewing;

const ORDER: Record<Level, number> = { high: 0, medium: 1, low: 2 };
const byRisk = <T extends { risk: Risk }>(items: T[]) => items.sort((a, b) => ORDER[a.risk.level] - ORDER[b.risk.level]);

/** Waits for both halves, so the summary never says "all clear" while still searching. */
function renderSummary() {
  const node = $("summary");
  if (!approvalLevels || !signerLevels) {
    node.className = "summary";
    node.textContent = "Checking…";
    return;
  }
  const summary = summarize(approvalLevels, signerLevels);
  node.className = `summary ${summary.level}`;
  node.textContent = summary.text;
}

async function renderApprovals(current: number) {
  const list = $("approvals");
  const items = await Promise.all(
    approvals.map(async (a) => {
      const info = await chain.tokenInfo(viewing, a.token).catch(() => undefined);
      const amount = info ? formatAmount(a.amount, info.decimals) : `${a.amount} (smallest units)`;
      const risk = approvalRisk(a.spender, info !== undefined && isUnlimited(a.amount, info.decimals));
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
      const expiry = a.liveUntil && latestLedger ? ` · ${expiresIn(a.liveUntil, latestLedger)}` : "";
      const li = row(
        `${short(a.spender)} can spend ${amount} ${info?.symbol ?? "of an unnamed token"}`,
        `App ${a.spender} · token ${a.token}${expiry}`,
        risk,
      );
      li.prepend(box);
      return { li, risk };
    }),
  );
  if (current !== lookup) return;
  approvalLevels = items.map((i) => i.risk.level);
  const rows = byRisk(items).map((i) => i.li);
  list.replaceChildren(...(rows.length ? rows : [row("No active approvals found", "See the coverage note above.")]));
  renderSummary();
  updateRevokeButton();
}

function updateRevokeButton() {
  revokeButton.disabled = selected.size === 0 || !canChange() || !contractId;
  revokeButton.textContent = !network.writable
    ? "Mainnet is check only"
    : !canChange()
      ? "Connect this wallet to revoke"
      : selected.size > REVOKE_BATCH_SIZE
        ? `Revoke the first ${REVOKE_BATCH_SIZE} selected`
        : "Revoke selected";
}

async function knownPairs(): Promise<Pair[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}${network.knownGrants}`);
  return res.ok ? ((await res.json()) as Pair[]) : [];
}

async function loadApprovals(owner: string, current: number) {
  const coverage = $("coverage");
  coverage.textContent = "Searching the last few days of activity…";
  $("approvals").replaceChildren();
  // Held locally so switching network mid-search cannot mix the two.
  const contract = contractId;
  const read = (p: Pair) => chain.readAllowance(owner, p);

  const recent = await recentCandidates(chain.events, owner);
  latestLedger = (await chain.events.ledgerRange()).latest;
  const first = await confirm(recent.candidates, read, network.concurrency);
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
  const second = contract
    ? await confirmInBatches(extra, (pairs) => chain.readAllowances(contract, owner, pairs), read, 20, progress)
    : await confirm(extra, read, network.concurrency);
  if (current !== lookup) return;
  approvals = mergeCandidates(approvals, second.approvals) as Approval[];
  await renderApprovals(current);

  const days = Math.max(1, Math.round(((latestLedger - recent.fromLedger) * 5) / 86_400));
  const failed = first.failed.length + second.failed.length;
  coverage.textContent =
    `Searched activity since ledger ${recent.fromLedger} (about ${days} days)` +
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

    const signerItems = byRisk(extraSigners(account).map((signer) => ({ signer, risk: signerRisk(signer) })));
    signerLevels = signerItems.map((i) => i.risk.level);
    const signerRows = signerItems.map(({ signer, risk }) => {
      const remove = el("button", "Remove");
      remove.disabled = !canChange();
      remove.addEventListener("click", () => removeSigner(signer));
      return row(short(signer.key), `${signer.key} · weight ${signer.weight}`, risk, remove);
    });
    signers.replaceChildren(...(signerRows.length ? signerRows : [row("None", "Only your own key can sign.")]));
    renderSummary();

    const assetRows = byRisk(powers.map((power) => ({ power, risk: assetRisk(power) }))).map(({ power, risk }) =>
      row(`${power.balance} ${power.code}`, `Issuer ${power.issuer}`, risk),
    );
    assets.replaceChildren(...(assetRows.length ? assetRows : [row("None", "No issuer can freeze or take back what you hold.")]));
  } catch (e) {
    if (current !== lookup) return;
    $("summary").textContent = "Could not check this account.";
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
  approvalLevels = signerLevels = undefined;
  latestLedger = 0;
  selected.clear();
  if (!keepStatus) status("");
  $("results").hidden = false;
  history.replaceState(null, "", `?network=${network.id}&address=${owner}`);
  renderSummary();
  updateRevokeButton();
  await Promise.all([
    loadAccountPowers(owner, current),
    loadApprovals(owner, current).catch((e) => {
      if (current !== lookup) return;
      $("coverage").textContent = `Could not finish the search: ${errorText(e)}`;
      $("summary").textContent = "The check did not finish, so this account may have more permissions.";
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
  const contract = contractId;
  const pairs = approvals.filter((a) => selected.has(pairKey(a))).slice(0, REVOKE_BATCH_SIZE);
  if (!contract || pairs.length === 0) return;
  void change(() => chain.revokeApprovals(contract, owner, pairs, (x) => sign(owner, x)), "Access revoked.");
});

$("lookup").addEventListener("submit", (event) => {
  event.preventDefault();
  void check(addressInput.value.trim());
});

function useNetwork(id: NetworkId) {
  network = NETWORKS[id];
  chain = createChain(network);
  contractId = network.writable ? testnetContract : undefined;
  networkSelect.value = id;
  $("connect").hidden = !network.writable;
  // Results from the other network would be misleading.
  lookup++;
  $("results").hidden = true;
  status("");
}

networkSelect.addEventListener("change", () => {
  useNetwork(networkSelect.value === "mainnet" ? "mainnet" : "testnet");
  if (addressInput.value.trim()) void check(addressInput.value.trim());
});

$("example").addEventListener("click", () => {
  useNetwork("testnet");
  addressInput.value = EXAMPLE_ACCOUNT;
  void check(EXAMPLE_ACCOUNT);
});

$("share").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    status("Link copied.");
  } catch {
    status("Copy the address from your browser's address bar.");
  }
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

/** The home page and the checker share one document, so old links keep working. */
function showView() {
  const { hash } = location;
  // "#how" and "#limits" are places on the home page; with no hash, a shared link means the checker.
  const linked = /[?&](address|network)=/.test(location.search);
  const checking = hash === "#check" || (hash === "" && linked);
  const root = document.documentElement;
  const changed = root.classList.contains("checking") !== checking;
  root.classList.toggle("checking", checking);
  if (!changed) return;
  if (checking || !hash) window.scrollTo(0, 0);
  else document.querySelector(hash)?.scrollIntoView();
}

window.addEventListener("hashchange", showView);
showView();

$("demo").addEventListener("click", () => {
  location.hash = "check";
  $("example").click();
});

// A shared link carries the network and address to check.
const params = new URLSearchParams(location.search);
useNetwork(params.get("network") === "mainnet" ? "mainnet" : "testnet");
const shared = params.get("address");
if (shared) {
  addressInput.value = shared;
  void check(shared);
}
