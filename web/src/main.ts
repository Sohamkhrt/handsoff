import { StrKey } from "@stellar/stellar-sdk";
import { $, el, row } from "./dom.ts";
import { formatAmount, isUnlimited, short } from "./format.ts";
import { wash } from "./effects.ts";
import { play, shred, still, toggleSounds } from "./flair.ts";
import { setUpHero } from "./hero.ts";
import { setUpInspect } from "./inspect-view.ts";
import { setUpLearn } from "./learn.ts";
import { confirm, confirmInBatches, mergeCandidates, pairKey, recentCandidates, type Approval, type Candidate, type Pair } from "./lib/approvals.ts";
import { createChain } from "./lib/chain.ts";
import { EXAMPLE_ACCOUNT, NETWORKS, REVOKE_BATCH_SIZE, type NetworkId } from "./lib/config.ts";
import { assetPowers, extraSigners, type Signer } from "./lib/powers.ts";
import { approvalRisk, assetRisk, signerRisk, summarize, type Level, type Risk } from "./lib/risk.ts";
import type { Item } from "./lib/score.ts";
import { createPracticeWallet, type Practice } from "./practice.ts";
import { present, resetStage, setUpStage } from "./stage.ts";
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
/** True once known apps are checked too; until then only bad news is certain. */
let approvalsDone = false;
let unchecked = 0;
/** Approvals already on screen, so that only new ones animate in. */
const shown = new Set<string>();
let practice: Practice | undefined;
/** Everything found by the current lookup, for the picture above the lists. */
let found: { apps: Item[]; keys: Item[]; issuers: Item[] } = { apps: [], keys: [], issuers: [] };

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

/** Which parts of the search have finished. */
function steps() {
  const done = { "step-keys": signerLevels !== undefined, "step-apps": approvalsDone, "step-issuers": signerLevels !== undefined };
  for (const [id, finished] of Object.entries(done)) $(id).classList.toggle("done", finished);
  $("steps").hidden = Object.values(done).every(Boolean);
}

/** Everything removable that is more than a low risk. */
const risky = () => [...found.apps, ...found.keys].filter((i) => i.level !== "low");

/** Two approvals side by side while the list is read, so the page never jumps from empty. */
const skeleton = () => [1, 2].map(() => el("li", "", "skeleton"));

/** Waits for the whole search, so the summary never says "all clear" while still looking. */
function renderSummary() {
  const node = $("summary");
  const summary = summarize(approvalLevels ?? [], signerLevels ?? []);
  const complete = approvalsDone && approvalLevels !== undefined && signerLevels !== undefined;
  present({
    address: viewing,
    network: network.id,
    items: [...found.apps, ...found.keys, ...found.issuers],
    complete,
    unchecked,
  });
  steps();
  $("fix-all").hidden = !complete || !canChange() || risky().length === 0;
  if (!complete && summary.level !== "high") {
    node.className = "summary checking";
    node.textContent = "Checking…";
    return;
  }
  node.className = `summary ${summary.level}`;
  node.textContent = summary.text;
  // Something that could not be checked must never turn the page green.
  wash(summary.level === "low" && unchecked ? null : summary.level, node);
}

/** Marks a row to slide in, one after another, the first time it appears. */
function arrive(li: HTMLElement, index: number) {
  li.classList.add("arrive");
  li.style.setProperty("--i", String(Math.min(index, 8)));
}

/** Signs with the practice wallet's own key when that is the account being changed. */
function signer(owner: string) {
  const { passphrase, id } = network;
  const local = id === "testnet" && practice?.address === owner ? practice.sign : undefined;
  return local ?? ((xdr: string) => sign(owner, xdr, passphrase));
}

function tickClock(node: HTMLElement) {
  const left = Math.max(0, Math.floor((Number(node.dataset.ends) - Date.now()) / 1000));
  const [d, h, m, sec] = [Math.floor(left / 86_400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
  node.textContent = `Runs out in about ${d}d ${h}h ${m}m ${sec}s`;
}
setInterval(() => document.querySelectorAll<HTMLElement>(".countdown").forEach(tickClock), 1000);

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
      box.disabled = !canChange();
      box.setAttribute("aria-label", `Select approval for ${short(a.spender)}`);
      box.addEventListener("change", () => {
        if (box.checked) selected.add(pairKey(a));
        else selected.delete(pairKey(a));
        updateRevokeButton();
      });
      const li = row(
        `${short(a.spender)} can spend ${amount} ${info?.symbol ?? "of an unnamed token"}`,
        `App ${a.spender} · token ${a.token}`,
        risk,
      );
      li.prepend(box);
      const item: Item = {
        id: pairKey(a),
        kind: "app",
        level: risk.level,
        title: `${short(a.spender)} can spend ${amount} ${info?.symbol ?? ""}`,
        reason: risk.reason,
        removable: true,
        amount,
        asset: info?.symbol ?? "tokens",
      };
      if (a.liveUntil && latestLedger) {
        const clock = el("small", "", "countdown");
        clock.dataset.ends = String(Date.now() + (a.liveUntil - latestLedger) * 5000);
        li.querySelector("div")!.append(clock);
        tickClock(clock);
      }
      return { li, risk, key: pairKey(a), item };
    }),
  );
  if (current !== lookup) return;
  approvalLevels = items.map((i) => i.risk.level);
  found.apps = items.map((i) => i.item);
  const rows = byRisk(items).map((item, index) => {
    item.li.dataset.key = item.key;
    if (!shown.has(item.key)) arrive(item.li, items.length - 1 - index);
    shown.add(item.key);
    return item.li;
  });
  const empty = approvalsDone ? "No active approvals found" : "Still looking…";
  list.replaceChildren(...(rows.length ? rows : [row(empty, "See the coverage note above.")]));
  renderSummary();
  updateRevokeButton();
}

/** Without the batch contract, each approval is its own transaction. */
const batchSize = () => (contractId ? REVOKE_BATCH_SIZE : 1);

function updateRevokeButton() {
  revokeButton.disabled = selected.size === 0 || !canChange();
  revokeButton.textContent = !network.writable
    ? "Mainnet is check only"
    : !canChange()
      ? "Connect this wallet to revoke"
      : selected.size <= batchSize()
        ? "Revoke selected"
        : batchSize() === 1
          ? `Revoke one of ${selected.size} selected`
          : `Revoke the first ${batchSize()} selected`;
}

async function knownPairs(): Promise<Pair[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}${network.knownGrants}`);
  return res.ok ? ((await res.json()) as Pair[]) : [];
}

async function loadApprovals(owner: string, current: number) {
  const coverage = $("coverage");
  coverage.textContent = "Searching the last few days of activity…";
  $("approvals").replaceChildren(...skeleton());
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
  const scan = $<HTMLProgressElement>("scan");
  scan.value = 0;
  scan.hidden = false;
  const progress = (done: number) => {
    if (current !== lookup) return;
    coverage.textContent = `Checked ${done} of ${extra.length} known apps for older approvals…`;
    scan.value = done / Math.max(1, extra.length);
    $("ring").style.setProperty("--p", String(scan.value));
  };
  // With the contract deployed, many allowances are read per request.
  const second = contract
    ? await confirmInBatches(extra, (pairs) => chain.readAllowances(contract, owner, pairs), read, 20, progress)
    : await confirm(extra, read, network.concurrency);
  if (current !== lookup) return;
  approvals = mergeCandidates(approvals, second.approvals) as Approval[];
  unchecked = first.failed.length + second.failed.length;
  approvalsDone = true;
  scan.hidden = true;
  $("ring").style.removeProperty("--p");
  await renderApprovals(current);

  const days = Math.max(1, Math.round(((latestLedger - recent.fromLedger) * 5) / 86_400));
  coverage.textContent =
    `Searched activity since ledger ${recent.fromLedger} (about ${days} days)` +
    `${recent.complete ? "" : ", but not all of it"}. Older approvals only show if the app is one of ` +
    `${known.length} on our list or you add it below, so this list may be incomplete.` +
    (unchecked ? ` ${unchecked} could not be checked.` : "");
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
    found.keys = signerItems.map(({ signer, risk }) => ({
      id: signer.key,
      kind: "key",
      level: risk.level,
      title: `Key ${short(signer.key)} can sign for you`,
      reason: risk.reason,
      removable: true,
    }));
    const signerRows = signerItems.map(({ signer, risk }, index) => {
      const remove = el("button", "Remove");
      remove.disabled = !canChange();
      remove.addEventListener("click", () => removeSigner(signer));
      const li = row(short(signer.key), `${signer.key} · weight ${signer.weight}`, risk, remove);
      li.dataset.key = signer.key;
      arrive(li, signerItems.length - 1 - index);
      return li;
    });
    signers.replaceChildren(...(signerRows.length ? signerRows : [row("None", "Only your own key can sign.")]));
    const assetItems = byRisk(powers.map((power) => ({ power, risk: assetRisk(power) })));
    found.issuers = assetItems.map(({ power, risk }) => ({
      id: `${power.code}:${power.issuer}`,
      kind: "issuer",
      level: risk.level,
      title: `${power.code}: its issuer has power over your balance`,
      reason: risk.reason,
      removable: false,
      frozen: power.frozen,
    }));
    renderSummary();

    const assetRows = assetItems.map(({ power, risk }) => {
      const li = row(`${power.balance} ${power.code}`, `Issuer ${power.issuer}`, risk);
      li.dataset.key = `${power.code}:${power.issuer}`;
      return li;
    });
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
  approvalsDone = false;
  unchecked = 0;
  shown.clear();
  found = { apps: [], keys: [], issuers: [] };
  resetStage(keepStatus);
  $("fix-list").hidden = true;
  $("scan").hidden = true;
  if (!keepStatus) wash(null);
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
      $("scan").hidden = true;
      $("summary").className = "summary";
      wash(null);
      $("coverage").textContent = `Could not finish the search: ${errorText(e)}`;
      $("summary").textContent = "The check did not finish, so this account may have more permissions.";
    }),
  ]);
}

/** Sweeps removed rows off the list before it is read again. */
async function sweep(keys: string[]) {
  const rows = [...document.querySelectorAll<HTMLElement>("#results li[data-key]")];
  for (const li of rows) {
    if (!keys.includes(li.dataset.key!)) continue;
    li.classList.add("leaving");
    shred(li);
  }
  for (const node of document.querySelectorAll<SVGElement>("#orbit-mine [data-id], #orbit-mine [data-tether]")) {
    if (keys.includes(node.dataset.id ?? node.dataset.tether ?? "")) node.classList.add("cut");
  }
  play("revoke");
  if (!still()) await new Promise((resolve) => setTimeout(resolve, 900));
}

/** Every change signed in this visit, with a link to check it. */
function receipt(what: string, hash: string) {
  const link = el("a", "View transaction");
  link.href = network.explorerTx + hash;
  link.target = "_blank";
  link.rel = "noreferrer";
  const li = el("li", `${new Date().toLocaleTimeString()} · ${what} `);
  li.append(link);
  $("receipt-list").append(li);
  $("receipts").hidden = false;
}

async function change(action: () => Promise<string>, done: string, removed: string[]) {
  status("Waiting for your wallet and the network…");
  revokeButton.disabled = true;
  try {
    const hash = await action();
    // Report success first: the re-check of older approvals takes a while.
    status(done, hash);
    receipt(done, hash);
    await sweep(removed);
    await check(viewing, true);
  } catch (e) {
    status(errorText(e));
    updateRevokeButton();
  }
}

/** Shows what would be removed, so nothing is signed that was not ticked. */
$("fix-all").addEventListener("click", () => {
  $("fix-items").replaceChildren(
    ...risky().map((item) => {
      const box = el("input");
      box.type = "checkbox";
      box.checked = true;
      box.value = item.id;
      const label = el("label");
      label.append(box, ` ${item.title}`);
      return label;
    }),
  );
  $("fix-list").hidden = false;
});

$("fix-confirm").addEventListener("click", async () => {
  const owner = viewing;
  const contract = contractId;
  const signWith = signer(owner);
  const size = batchSize();
  const ticked = new Set([...document.querySelectorAll<HTMLInputElement>("#fix-items input:checked")].map((b) => b.value));
  const pairs = approvals.filter((a) => ticked.has(pairKey(a)));
  const account = await chain.loadAccount(owner);
  const keys = extraSigners(account).filter((k) => ticked.has(k.key));
  $("fix-list").hidden = true;
  const removed: string[] = [];
  let hash = "";
  try {
    for (let i = 0; i < pairs.length; i += size) {
      const part = pairs.slice(i, i + size);
      status(`Removing approvals ${i + 1} to ${i + part.length} of ${pairs.length}. Sign in your wallet.`);
      hash = await chain.revokeApprovals(contract, owner, part, signWith);
      receipt("Access revoked.", hash);
      removed.push(...part.map(pairKey));
    }
    for (const key of keys) {
      status("Removing an extra key. Sign in your wallet.");
      hash = await chain.removeSigner(owner, key, signWith);
      receipt("Key removed.", hash);
      removed.push(key.key);
    }
    status("Done. Reading the account again.", hash || undefined);
  } catch (e) {
    status(`Stopped after ${removed.length} removed: ${errorText(e)}`);
  }
  if (!removed.length || viewing !== owner) return;
  await sweep(removed);
  await check(owner, true);
});

/** Show only one risk level, or turn the order round. */
function arrange() {
  const show = $<HTMLSelectElement>("filter").value;
  const reverse = $<HTMLSelectElement>("sort").value === "best";
  for (const list of ["approvals", "signers", "assets"].map((id) => $(id))) {
    list.classList.toggle("reverse", reverse);
    for (const li of list.querySelectorAll<HTMLElement>("li[data-level]")) {
      li.hidden = show !== "all" && li.dataset.level !== show;
    }
  }
}
$("filter").addEventListener("change", arrange);
$("sort").addEventListener("change", arrange);
// New rows arrive in stages, so the choice is applied again as they do.
new MutationObserver(arrange).observe($("results"), { childList: true, subtree: true });

$("sound").addEventListener("click", () => {
  const on = toggleSounds();
  $("sound").textContent = on ? "Sounds on" : "Sounds off";
  $("sound").setAttribute("aria-pressed", String(on));
  if (on) play("SAFE");
});

function removeSigner(key: Signer) {
  const owner = viewing;
  const signWith = signer(owner);
  return change(() => chain.removeSigner(owner, key, signWith), "Key removed.", [key.key]);
}

revokeButton.addEventListener("click", () => {
  const owner = viewing;
  const contract = contractId;
  const signWith = signer(owner);
  const pairs = approvals.filter((a) => selected.has(pairKey(a))).slice(0, batchSize());
  if (pairs.length === 0) return;
  void change(() => chain.revokeApprovals(contract, owner, pairs, signWith), "Access revoked.", pairs.map(pairKey));
});

$("practice").addEventListener("click", async () => {
  const button = $<HTMLButtonElement>("practice");
  button.disabled = true;
  useNetwork("testnet");
  addressInput.value = "";
  try {
    practice = await createPracticeWallet(chain, status);
    // The visitor may have moved on to another network while it was being set up.
    if (network.id !== "testnet" || addressInput.value) return;
    wallet = practice.address;
    addressInput.value = wallet;
    await check(wallet);
    status("Practice wallet ready. Its key stays in this tab. Tick an approval and press Revoke.");
  } catch (e) {
    status(`Could not make a practice wallet: ${errorText(e)}`);
  } finally {
    button.disabled = false;
  }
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
  networkSelect.options[1]!.text = NETWORKS.mainnet.writable ? "Mainnet: check and revoke" : "Mainnet: check only";
  $("connect").hidden = !network.writable;
  // Results from the other network would be misleading.
  lookup++;
  $("results").hidden = true;
  wash(null);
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

/** The home page, the checker and the transaction reader share one document, so old links keep working. */
function showView() {
  const { hash } = location;
  // "#how" and "#limits" are places on the home page; with no hash, a shared link means the checker.
  const linked = /[?&](address|network)=/.test(location.search);
  const view = hash === "#inspect" ? "inspecting" : hash === "#check" || (hash === "" && linked) ? "checking" : "";
  const root = document.documentElement;
  const changed = root.className !== view;
  root.className = view;
  if (!changed) return;
  wash(null);
  if (view || !hash) window.scrollTo(0, 0);
  else document.querySelector(hash)?.scrollIntoView();
}

window.addEventListener("hashchange", showView);
showView();
setUpInspect();
setUpHero();
setUpStage(status);
setUpLearn();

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
