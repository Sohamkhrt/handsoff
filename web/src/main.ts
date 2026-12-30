import { StrKey } from "@stellar/stellar-sdk";
import { directory, knownPairs } from "./directory.ts";
import { $, download, el, fill, link, row, setUpTabs, store, stored } from "./dom.ts";
import { formatAmount, isUnlimited, short } from "./format.ts";
import { wash } from "./effects.ts";
import { play, shred, still } from "./flair.ts";
import { setUpLanguage } from "./i18n/index.ts";
import { knownKeys, showHealth, showRules, showWarnings } from "./health-view.ts";
import { setUpHelp } from "./help-view.ts";
import { setUpHero } from "./hero.ts";
import { setUpInspect } from "./inspect-view.ts";
import { setUpLearn } from "./learn.ts";
import { nextSteps } from "./lib/advice.ts";
import { confirm, confirmInBatches, mergeCandidates, pairKey, recentCandidates, type Approval, type Candidate, type Pair } from "./lib/approvals.ts";
import { createChain } from "./lib/chain.ts";
import { EXAMPLE_ACCOUNT, EXAMPLE_SMART_WALLET, NETWORKS, REVOKE_BATCH_SIZE, type NetworkId } from "./lib/config.ts";
import { appName, type Directory } from "./lib/directory.ts";
import { reminder, toCsv } from "./lib/exports.ts";
import type { Offer } from "./lib/health.ts";
import { fetchPast, type Past } from "./lib/history.ts";
import { approvalItem, assetItem, ruleItem, signerItem } from "./lib/items.ts";
import { assetPowers, extraSigners, type Signer } from "./lib/powers.ts";
import { approvalRisk, assetRisk, signerRisk, summarize, type Level, type Risk } from "./lib/risk.ts";
import { isAddress } from "./lib/scan.ts";
import type { Item } from "./lib/score.ts";
import { resolveName } from "./lib/toml.ts";
import { createPracticeWallet, type Practice } from "./practice.ts";
import { setUpPrefs } from "./prefs.ts";
import { approve } from "./preview.ts";
import { setUpRescue, updateRescue } from "./rescue-view.ts";
import { setUpSend } from "./send-view.ts";
import { present, resetStage, setUpStage } from "./stage.ts";
import { connect, sign } from "./wallet.ts";
import { setUpWatch, watch } from "./watch-view.ts";

const testnetContract: string | undefined = import.meta.env.VITE_REVOKE_CONTRACT_ID;

let network = NETWORKS.testnet;
let chain = createChain(network, { approve });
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
let names: Directory | undefined;
/** The account's own past, shared by the approvals, warnings and history tab. */
let past: Promise<Past | undefined> = Promise.resolve(undefined);
let openOffers: number | undefined;
/** What could and could not be checked, in the order it finished. */
const checked = new Map<string, { ok: boolean; detail: string }>();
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
  const items = [...found.apps, ...found.keys, ...found.issuers];
  $("next").hidden = !complete;
  if (complete) {
    $("next-steps").replaceChildren(...nextSteps(items, canChange()).map((text) => el("li", text)));
    updateRescue({ address: viewing, approvals: found.apps.length, keys: found.keys.filter((k) => k.removable).length, offers: openOffers });
  }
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

const LEDGERS_PER_DAY = 17_280;

/** "12.5" in a token with 7 decimals is 125000000. */
function toUnits(text: string, decimals: number): bigint | undefined {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(text.trim());
  if (!match || (match[2]?.length ?? 0) > decimals) return undefined;
  return BigInt(match[1]! + (match[2] ?? "").padEnd(decimals, "0"));
}

/** A small form under an approval, to lower its limit or move its end date. */
function limitEditor(a: Approval, decimals: number, symbol: string) {
  const form = el("form", "", "editor");
  form.hidden = true;
  const amount = el("input");
  amount.inputMode = "decimal";
  amount.value = isUnlimited(a.amount, decimals) ? "" : formatAmount(a.amount, decimals).replaceAll(",", "");
  amount.placeholder = `Amount in ${symbol}`;
  const days = el("input");
  days.type = "number";
  days.min = "1";
  days.max = "150";
  days.value = "30";
  const first = el("label", `New limit (${symbol})`);
  first.append(amount);
  const second = el("label", "Ends after (days)");
  second.append(days);
  const submit = el("button", "Review change");
  submit.type = "submit";
  form.append(first, second, submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const units = toUnits(amount.value, decimals);
    const length = Number(days.value);
    if (units === undefined || units <= 0n) return status(`Enter a limit above zero, in ${symbol}. To remove access, use Revoke.`);
    if (units > a.amount) return status("HandsOff only lowers limits. Raise one in the app that needs it.");
    if (!Number.isInteger(length) || length < 1 || length > 150) return status("Pick between 1 and 150 days.");
    const owner = viewing;
    const signWith = signer(owner);
    const what = `Let ${short(a.spender)} spend at most ${amount.value.trim()} ${symbol}, for about ${length} days`;
    void change(async () => chain.setAllowance(owner, a, units, (await chain.latestLedger()) + length * LEDGERS_PER_DAY, what, signWith), "Limit changed.", []);
  });
  return form;
}

async function renderApprovals(current: number) {
  const list = $("approvals");
  const items = await Promise.all(
    approvals.map(async (a) => {
      const info = await chain.tokenInfo(viewing, a.token).catch(() => undefined);
      const name = appName(names, network.id, a.spender);
      const item = approvalItem(a, info, name);
      const risk: Risk = { level: item.level, reason: item.reason };
      const box = el("input");
      box.type = "checkbox";
      box.checked = selected.has(pairKey(a));
      box.disabled = !canChange();
      box.setAttribute("aria-label", `Select approval for ${name ?? short(a.spender)}`);
      box.addEventListener("change", () => {
        if (box.checked) selected.add(pairKey(a));
        else selected.delete(pairKey(a));
        updateRevokeButton();
      });
      const li = row(item.title, `App ${a.spender} · token ${a.token}`, risk);
      li.prepend(box);
      const body = li.querySelector("div")!;
      if (name) body.append(el("small", "Named on our public list.", "about"));
      if (a.liveUntil && latestLedger) {
        const ends = Date.now() + (a.liveUntil - latestLedger) * 5000;
        const clock = el("small", "", "countdown");
        clock.dataset.ends = String(ends);
        body.append(clock);
        tickClock(clock);
        if (ends - Date.now() > 14 * 86_400_000) {
          const remind = el("button", "Remind me to review this", "link");
          remind.type = "button";
          remind.addEventListener("click", () =>
            download("review-approval.ics", reminder("Review a Stellar approval", `${item.title}. ${location.href}`, new Date(Date.now() + 14 * 86_400_000)), "text/calendar"),
          );
          body.append(remind);
        }
      }
      if (canChange() && info) {
        const editor = limitEditor(a, info.decimals, info.symbol);
        const open = el("button", "Change limit");
        open.type = "button";
        open.setAttribute("aria-expanded", "false");
        open.addEventListener("click", () => {
          editor.hidden = !editor.hidden;
          open.setAttribute("aria-expanded", String(!editor.hidden));
        });
        body.append(editor);
        li.append(open);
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
  list.replaceChildren(...(rows.length ? rows : [row(empty, "See what was checked for the limits.")]));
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

/** Records what a source did, for the "What was checked" tab. */
function note(what: string, ok: boolean, detail: string) {
  checked.set(what, { ok, detail });
  fill(
    $("checked"),
    [...checked].map(([name, c]) => row(`${c.ok ? "✓" : "!"} ${name}`, c.detail, undefined)),
    "Nothing yet.",
  );
}

async function loadApprovals(owner: string, current: number) {
  const coverage = $("coverage");
  coverage.textContent = "Searching the last few days of activity…";
  $("approvals").replaceChildren(...skeleton());
  // Held locally so switching network mid-search cannot mix the two.
  const contract = contractId;
  const read = (p: Pair) => chain.readAllowance(owner, p);

  names = await directory();
  const [recent, history] = await Promise.all([recentCandidates(chain.events, owner), past]);
  latestLedger = (await chain.events.ledgerRange()).latest;
  const days = Math.max(1, Math.round(((latestLedger - recent.fromLedger) * 5) / 86_400));
  note("Recent activity", recent.complete, `The last ${days} days of approval events${recent.complete ? "." : ", but not all of them."}`);
  const older: Candidate[] = (history?.grants ?? []).map((g) => ({ token: g.token, spender: g.spender, liveUntil: g.liveUntil, source: "history" }));
  if (StrKey.isValidContract(owner)) note("Account history", false, "Smart wallets have no history we can read, so older approvals rely on the known list.");
  else if (!history) note("Account history", false, "Could not be read.");
  else note("Account history", history.complete, `Your transactions back to ${history.since?.slice(0, 10) ?? "the start"}${history.complete ? "." : ". Older ones were not read."}`);
  const started = mergeCandidates(recent.candidates, older);
  const first = await confirm(started, read, network.concurrency);
  if (current !== lookup) return;
  approvals = first.approvals;
  await renderApprovals(current);

  const known: Candidate[] = (await knownPairs(network.knownGrants)).map((p) => ({ ...p, source: "known" }));
  const extra = mergeCandidates(started, known).slice(started.length);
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

  note("Known apps", true, `${known.length} known app and token pairs.`);
  note("Each approval on-chain", unchecked === 0, unchecked ? `${unchecked} could not be checked.` : "Every candidate was confirmed with the token itself.");
  coverage.textContent =
    "An approval can be missed if someone else submitted it for you long ago and the app is not on our list. You can add one below." +
    (unchecked ? ` ${unchecked} could not be checked.` : "");
}

/** A smart wallet's signers live in its own contract. */
async function loadSmartPowers(owner: string, current: number) {
  const rules = await chain.smartRules(owner);
  if (current !== lookup) return;
  found.keys = (rules ?? []).map(ruleItem);
  signerLevels = found.keys.map((k) => k.level);
  note("Signing rules", rules !== undefined, rules ? `${rules.length} smart wallet rules.` : "This kind of smart wallet cannot be read yet.");
  note("Asset issuers", false, "A smart wallet's token balances cannot be listed, so issuer powers were not checked.");
  showRules(rules);
  fill($("signers"), found.keys.map((k) => row(k.title, "", { level: k.level, reason: k.reason })), rules ? "No rules found." : "Could not read this wallet's signers.");
  fill($("assets"), [], "Not checked for smart wallets.");
  renderSummary();
}

function showHistory(history: Past | undefined) {
  $("history-note").textContent = !history
    ? "No history could be read for this account."
    : `From your own transactions${history.complete ? "" : ", newest first. Older ones were not read"}.`;
  fill(
    $("history"),
    (history?.changes ?? []).slice(0, 100).map((c) => {
      const li = row(c.text, new Date(c.date).toLocaleString());
      li.append(link("View", network.explorerTx + c.hash));
      return li;
    }),
    "No changes to access found.",
  );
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
    found.keys = signerItems.map(({ signer }) => signerItem(signer));
    const signerRows = signerItems.map(({ signer, risk }, index) => {
      const remove = el("button", "Remove");
      remove.disabled = !canChange();
      remove.addEventListener("click", () => removeSigner(signer));
      const mine = el("button", "", "link");
      const li = row(short(signer.key), `${signer.key} · weight ${signer.weight}`, risk, remove);
      const label = el("small", "", "about");
      const mark = () => {
        const known = knownKeys.has(owner, signer.key);
        label.textContent = known ? "You marked this key as yours. " : "You have not said this key is yours. ";
        mine.textContent = known ? "Undo" : "It is mine";
        mine.setAttribute("aria-pressed", String(known));
      };
      mine.type = "button";
      mine.addEventListener("click", () => {
        knownKeys.toggle(owner, signer.key);
        mark();
      });
      mark();
      label.append(mine);
      li.querySelector("div")!.append(label);
      li.dataset.key = signer.key;
      arrive(li, signerItems.length - 1 - index);
      return li;
    });
    signers.replaceChildren(...(signerRows.length ? signerRows : [row("None", "Only your own key can sign.")]));
    const assetItems = byRisk(powers.map((power) => ({ power, risk: assetRisk(power) })));
    found.issuers = assetItems.map(({ power }) => assetItem(power));
    note("Signing keys", true, "Read from your account.");
    note("Asset issuers", true, "The settings of every asset you hold.");
    renderSummary();

    const assetRows = assetItems.map(({ power, risk }) => {
      const li = row(`${power.balance} ${power.code}`, `Issuer ${power.issuer}`, risk);
      li.dataset.key = `${power.code}:${power.issuer}`;
      return li;
    });
    assets.replaceChildren(...(assetRows.length ? assetRows : [row("None", "No issuer can freeze or take back what you hold.")]));

    void past.then((history) => {
      if (history && current === lookup) showWarnings(history);
    });
    await showHealth(
      chain,
      network,
      account,
      {
        canChange: canChange(),
        removeTrustline: (code, issuer) => {
          const signWith = signer(owner);
          void change(() => chain.removeTrustline(owner, code, issuer, signWith), `Stopped holding ${code}.`, []);
        },
        cancelOffer: (offer: Offer) => {
          const signWith = signer(owner);
          void change(() => chain.cancelOffer(owner, offer, signWith), "Offer cancelled.", []);
        },
      },
      () => current === lookup,
    );
  } catch (e) {
    if (current !== lookup) return;
    $("summary").textContent = "Could not check this account.";
    note("Signing keys", false, "The account could not be loaded.");
    $("retry").hidden = false;
    signers.replaceChildren(row("Could not load this account", errorText(e)));
    assets.replaceChildren(row("Could not load this account", errorText(e)));
  }
}

function remember(address: string) {
  const list = [address, ...stored<string[]>("handsoff:recent", []).filter((a) => a !== address)].slice(0, 5);
  store("handsoff:recent", list);
  showRecent();
}

function showRecent() {
  const list = stored<string[]>("handsoff:recent", []);
  $("recent").hidden = list.length === 0;
  $("recent-list").replaceChildren(...list.map((a) => Object.assign(el("option"), { value: a })));
  $("recent-items").replaceChildren(
    ...list.map((address) => {
      const button = el("button", short(address), "link");
      button.type = "button";
      button.title = address;
      button.addEventListener("click", () => {
        addressInput.value = address;
        void check(address);
      });
      return button;
    }),
  );
}

/** Says what went wrong in words that suggest what to do. */
function explain(e: unknown): string {
  const text = errorText(e);
  if (/failed to fetch|network|timeout|429|503/i.test(text)) return "The Stellar servers did not answer. Check your connection and try again.";
  if (/not found|404/i.test(text)) return `This account was not found on ${network.id}. Check the network, or fund it first.`;
  return text;
}

async function check(owner: string, keepStatus = false) {
  if (owner.includes("*")) {
    status("Looking up the name…");
    try {
      const { address } = await resolveName(owner);
      addressInput.value = address;
      return check(address);
    } catch (e) {
      status(errorText(e));
      return;
    }
  }
  if (!isAddress(owner)) {
    status("That is not a valid address. It starts with G (or C for a smart wallet) and is 56 characters long.");
    return;
  }
  const smart = StrKey.isValidContract(owner);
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
  openOffers = undefined;
  checked.clear();
  $("retry").hidden = true;
  updateRescue(undefined);
  remember(owner);
  for (const id of ["history", "offers", "claimables", "holdings", "reserves", "control", "rules", "warnings"]) $(id).replaceChildren();
  $("reserve-total").textContent = "";
  $("warnings-section").hidden = true;
  note("Network", true, `${network.id === "mainnet" ? "Mainnet, the real network." : "Testnet, the practice network."}`);
  past = smart ? Promise.resolve(undefined) : fetchPast(network.horizonUrl, owner, network.passphrase).catch(() => undefined);
  void past.then((history) => current === lookup && showHistory(history));
  if (!smart) void chain.offers(owner).then((o) => (openOffers = o.length), () => {});
  selected.clear();
  if (!keepStatus) status("");
  $("results").hidden = false;
  history.replaceState(null, "", `?network=${network.id}&address=${owner}`);
  renderSummary();
  updateRevokeButton();
  await Promise.all([
    (smart ? loadSmartPowers : loadAccountPowers)(owner, current),
    loadApprovals(owner, current).catch((e) => {
      if (current !== lookup) return;
      $("scan").hidden = true;
      $("summary").className = "summary";
      wash(null);
      $("coverage").textContent = `Could not finish the search: ${explain(e)}`;
      $("retry").hidden = false;
      note("Approvals", false, explain(e));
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
    status(explain(e));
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
  chain = createChain(network, { approve });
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

const VIEWS: Record<string, string> = { "#check": "checking", "#inspect": "inspecting", "#watch": "watching", "#rescue": "rescuing", "#help": "helping" };

/** All the pages share one document, so old links keep working. */
function showView() {
  const { hash } = location;
  // "#how" and "#limits" are places on the home page; with no hash, a shared link means the checker.
  const linked = /[?&](address|network)=/.test(location.search);
  const view = VIEWS[hash] ?? (hash === "" && linked ? "checking" : "");
  const root = document.documentElement;
  const changed = root.className !== view;
  root.className = view;
  $<HTMLDetailsElement>("prefs").open = false;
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
setUpPrefs();
setUpSend();
setUpWatch();
setUpRescue();
setUpHelp();
setUpLanguage();
setUpTabs(document.querySelector<HTMLElement>("#checker .tabs")!);
showRecent();

$("retry").addEventListener("click", () => void check(viewing || addressInput.value.trim()));
$("recent-clear").addEventListener("click", () => {
  store("handsoff:recent", []);
  showRecent();
});
$("watch-add").addEventListener("click", () => status(watch(viewing, network.id)));
$("csv").addEventListener("click", () => {
  const items = [...found.apps, ...found.keys, ...found.issuers];
  download("handsoff-report.csv", toCsv(viewing, network.id, items, new Date().toISOString().slice(0, 10)), "text/csv");
});
$("pdf").addEventListener("click", () => window.print());
$<HTMLAnchorElement>("feedback").href =
  `https://github.com/Sohamkhrt/handsoff/issues/new?title=${encodeURIComponent("Wrong or missing result")}&body=${encodeURIComponent("Network:\nWhat I expected:\nWhat HandsOff showed:\n")}`;
$("example-smart").addEventListener("click", () => {
  useNetwork("testnet");
  addressInput.value = EXAMPLE_SMART_WALLET;
  void check(EXAMPLE_SMART_WALLET);
});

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
