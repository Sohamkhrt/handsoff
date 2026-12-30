/** Several wallets on one list, checked together, with what changed since last time. */
import { $, el, fill, row, store, stored } from "./dom.ts";
import { directory, knownPairs } from "./directory.ts";
import { short } from "./format.ts";
import { createChain } from "./lib/chain.ts";
import { NETWORKS, type NetworkId } from "./lib/config.ts";
import { isAddress, scan } from "./lib/scan.ts";
import { difference, seen, type Watched } from "./lib/watch.ts";

const KEY = "handsoff:watch";
const EVERY = 5 * 60_000;
const news = new Map<string, string>();
let busy = false;

const list = () => stored<Watched[]>(KEY, []);
const id = (w: Watched) => `${w.network}:${w.address}`;

export function watch(address: string, network: NetworkId, label = "") {
  const all = list();
  if (!isAddress(address)) return "That is not a Stellar address.";
  if (all.some((w) => w.address === address && w.network === network)) return "Already on your watchlist.";
  if (all.length >= 20) return "The watchlist holds up to 20 wallets.";
  store(KEY, [...all, { address, network, label }]);
  render();
  return "Added to your watchlist.";
}

function render() {
  fill(
    $("watched"),
    list().map((w) => {
      const open = el("a", "Open", "button");
      open.href = `?network=${w.network}&address=${w.address}#check`;
      const remove = el("button", "Remove");
      remove.addEventListener("click", () => {
        store(KEY, list().filter((other) => id(other) !== id(w)));
        render();
      });
      const state = w.checked ? `Score ${w.score} · checked ${new Date(w.checked).toLocaleString()}` : "Not checked yet";
      const li = row(w.label || short(w.address), `${short(w.address)} · ${w.network} · ${state}`, undefined, open, remove);
      const change = news.get(id(w));
      if (change) li.querySelector("div")!.append(el("small", change, "news"));
      return li;
    }),
    "No wallets yet. Add one above.",
  );
}

async function checkAll(alert: boolean) {
  if (busy) return;
  busy = true;
  const status = $("watch-status");
  const names = await directory();
  const wallets = list();
  let failures = 0;
  for (const [i, w] of wallets.entries()) {
    status.textContent = `Checking ${i + 1} of ${wallets.length}…`;
    const network = NETWORKS[w.network];
    try {
      // The long list of known apps is left to a full check, to keep this fast.
      const known = w.items ? [] : await knownPairs(network.knownGrants);
      const extra = (w.items ?? []).filter((s) => s.kind === "app").map((s) => ({ token: s.id.split(":")[0]!, spender: s.id.split(":")[1]! }));
      const report = await scan(createChain(network), network, w.address, { known: [...known, ...extra], directory: names });
      const current = seen(report.items);
      const { added, removed } = difference(w.items ?? current, current);
      const text = [
        added.length ? `New: ${added.map((a) => a.title).join("; ")}.` : "",
        removed.length ? `Gone: ${removed.map((a) => a.title).join("; ")}.` : "",
      ].join(" ").trim();
      if (text) news.set(id(w), text);
      if (added.length && alert && "Notification" in window && Notification.permission === "granted") {
        new Notification(`New access on ${w.label || short(w.address)}`, { body: added.map((a) => a.title).join("\n") });
      }
      // Re-read, in case the list was edited while this wallet was being checked.
      store(KEY, list().map((o) => (id(o) === id(w) ? { ...o, items: current, score: report.score, checked: report.checked } : o)));
    } catch {
      failures++;
      news.set(id(w), "Could not check this wallet just now.");
    }
    render();
  }
  status.textContent = !wallets.length ? "Add a wallet first." : failures ? `Done. ${failures} could not be checked.` : "All checked.";
  busy = false;
}

export function setUpWatch() {
  let timer = 0;
  $("watch-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const address = $<HTMLInputElement>("watch-address");
    const label = $<HTMLInputElement>("watch-label");
    const network = $<HTMLSelectElement>("watch-network").value === "mainnet" ? "mainnet" : "testnet";
    $("watch-status").textContent = watch(address.value.trim(), network, label.value.trim());
    address.value = label.value = "";
  });
  $("watch-check").addEventListener("click", () => void checkAll(false));
  $<HTMLInputElement>("watch-alerts").addEventListener("change", async (event) => {
    const box = event.target as HTMLInputElement;
    clearInterval(timer);
    if (!box.checked) return;
    if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission();
    const allowed = "Notification" in window && Notification.permission === "granted";
    $("watch-status").textContent = allowed
      ? "Checking every 5 minutes while this page stays open."
      : "Notifications are blocked, so changes will only show on this page.";
    timer = window.setInterval(() => void checkAll(true), EVERY);
    void checkAll(true);
  });
  render();
}
