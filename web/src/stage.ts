/** The picture above the lists: score, the account's own orbit and the worst case. */
import { $ } from "./dom.ts";
import { score, type Item } from "./lib/score.ts";
import { drawOrbit } from "./orbit.ts";
import { playReplay } from "./replay.ts";

export interface Snapshot {
  items: Item[];
  complete: boolean;
}

let latest: Snapshot = { items: [], complete: false };
let shownScore = 0;
let counting = 0;
let drawn = "";

function countTo(target: number) {
  const node = $("score");
  cancelAnimationFrame(counting);
  const from = shownScore;
  const started = performance.now();
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tick = (now: number) => {
    const t = still ? 1 : Math.min(1, (now - started) / 900);
    shownScore = Math.round(from + (target - from) * (1 - (1 - t) ** 3));
    node.textContent = String(shownScore);
    if (t < 1) counting = requestAnimationFrame(tick);
  };
  counting = requestAnimationFrame(tick);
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

export function present(snapshot: Snapshot) {
  latest = snapshot;
  const { items, complete } = snapshot;
  // Redrawing restarts the animations, so only do it when something changed.
  const now = JSON.stringify([complete, items.map((i) => [i.id, i.level])]);
  if (now === drawn) return;
  drawn = now;
  drawOrbit($("orbit-mine") as unknown as SVGSVGElement, items, complete, pick);
  $("replay-button").hidden = !complete;
  if (complete) countTo(score(items));
  else $("score").textContent = "…";
}

export function resetStage() {
  drawn = "";
  shownScore = 0;
  cancelAnimationFrame(counting);
  $("picked").textContent = "";
  $("replay").hidden = true;
}

export function setUpStage() {
  $("replay-button").addEventListener("click", () => playReplay(latest.items));
}
