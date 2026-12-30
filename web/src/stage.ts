/** The picture above the lists: score, gauge, stamp, your orbit, the worst case and what to do with it. */
import { $ } from "./dom.ts";
import { confetti, play, still, tabVerdict } from "./flair.ts";
import { compare, reportText, type Saved } from "./lib/report.ts";
import { grade, score, worstCase, type Item } from "./lib/score.ts";
import { drawOrbit } from "./orbit.ts";
import { playReplay } from "./replay.ts";
import { downloadBadge, downloadCard } from "./share.ts";

export interface Snapshot {
  address: string;
  network: string;
  items: Item[];
  complete: boolean;
  unchecked: number;
}

let latest: Snapshot = { address: "", network: "", items: [], complete: false, unchecked: 0 };
let shownScore = 0;
let counting = 0;
let typing = 0;
let drawn = "";
/** The score before a change was signed, for the before and after. */
let before: number | undefined;

const today = () => new Date().toISOString().slice(0, 10);

function countTo(target: number) {
  const node = $("score");
  cancelAnimationFrame(counting);
  const from = shownScore;
  const started = performance.now();
  const tick = (now: number) => {
    const t = still() ? 1 : Math.min(1, (now - started) / 900);
    shownScore = Math.round(from + (target - from) * (1 - (1 - t) ** 3));
    node.textContent = String(shownScore);
    if (t < 1) counting = requestAnimationFrame(tick);
  };
  counting = requestAnimationFrame(tick);
}

function type(text: string) {
  const node = $("oneline");
  clearInterval(typing);
  node.setAttribute("aria-label", text);
  // Typing letter by letter only works in the language the line was written in.
  let length = still() || document.documentElement.lang !== "en" ? text.length : 0;
  node.textContent = text.slice(0, length);
  typing = window.setInterval(() => {
    node.textContent = text.slice(0, ++length);
    if (length >= text.length) clearInterval(typing);
  }, 18);
}

function pick(item: Item) {
  $("picked").textContent = `${item.title}. ${item.reason}.`;
  const row = document.querySelector<HTMLElement>(`#results li[data-key="${CSS.escape(item.id)}"]`);
  if (!row) return;
  row.scrollIntoView({ block: "center", behavior: "smooth" });
  row.classList.remove("flash");
  void row.offsetWidth;
  row.classList.add("flash");
}

/** Remembers each check in this browser only, to say what changed next time. */
function remember(snapshot: Snapshot) {
  const key = `handsoff:${snapshot.network}:${snapshot.address}`;
  const note = $("compare");
  try {
    const old = localStorage.getItem(key);
    note.textContent = old ? compare(JSON.parse(old) as Saved, snapshot.items) : "";
    const saved: Saved = { date: today(), score: score(snapshot.items), ids: snapshot.items.map((i) => i.id) };
    localStorage.setItem(key, JSON.stringify(saved));
  } catch {
    note.textContent = ""; // Storage can be switched off; the check still works.
  }
}

function judge({ items, unchecked }: Snapshot) {
  const found = grade(items);
  // Something that could not be checked must never be stamped safe.
  const verdict = found === "SAFE" && unchecked ? "CAREFUL" : found;
  const total = score(items);
  countTo(total);
  $("needle").style.rotate = `${total * 1.8 - 90}deg`;
  const stamp = $("stamp");
  stamp.textContent = verdict;
  stamp.className = `stamp ${verdict}`;
  tabVerdict(verdict);
  type(worstCase(items));
  play(verdict);
  const stage = $("stage");
  stage.classList.remove("shake");
  void stage.offsetWidth;
  if (verdict === "DANGER") stage.classList.add("shake");
  if (verdict === "SAFE" && !items.some((i) => i.removable)) confetti();
  $("before-after").textContent =
    before !== undefined && before !== total ? `Before your change: ${before}. Now: ${total}.` : "";
  $("badge-button").hidden = verdict !== "SAFE" || items.some((i) => i.removable);
  // The most serious row keeps pulsing until it is dealt with.
  document.querySelector(".worst")?.classList.remove("worst");
  const worst = items.find((i) => i.level === "high");
  if (worst) document.querySelector(`#results li[data-key="${CSS.escape(worst.id)}"]`)?.classList.add("worst");
  remember(latest);
}

export function present(snapshot: Snapshot) {
  latest = snapshot;
  const { items, complete } = snapshot;
  // Redrawing restarts the animations, so only do it when something changed.
  const now = JSON.stringify([complete, items.map((i) => [i.id, i.level])]);
  if (now === drawn) return;
  drawn = now;
  drawOrbit($("orbit-mine") as unknown as SVGSVGElement, items, complete, pick);
  $("count").textContent = `${items.length} ${items.length === 1 ? "permission" : "permissions"} found${complete ? "" : " so far"}`;
  $("replay-button").hidden = !complete;
  $("takeaway").hidden = !complete;
  if (complete) judge(snapshot);
  else {
    $("score").textContent = "…";
    $("stamp").textContent = "";
    $("stamp").className = "stamp";
    $("oneline").textContent = "";
  }
}

/** Call with `changing` when the same account is about to be read again after a signature. */
export function resetStage(changing = false) {
  before = changing && latest.complete ? score(latest.items) : undefined;
  drawn = "";
  if (!changing) {
    shownScore = 0;
    tabVerdict(null);
  }
  cancelAnimationFrame(counting);
  clearInterval(typing);
  $("picked").textContent = "Click anything circling your wallet to see what it can do.";
  $("compare").textContent = $("before-after").textContent = "";
  $("replay").hidden = true;
}

export function setUpStage(say: (message: string) => void) {
  $("replay-button").addEventListener("click", () => playReplay(latest.items));
  $("card-button").addEventListener("click", () => downloadCard(latest.address, latest.network, latest.items, today()));
  $("badge-button").addEventListener("click", () => downloadBadge(latest.address, today()));
  $("copy-report").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(reportText(latest.address, latest.network, latest.items, today()));
      say("Report copied.");
    } catch {
      say("Your browser did not allow copying.");
    }
  });
}
