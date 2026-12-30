/** Your wallet in the middle, and everything that can reach it circling round. */
import type { Item } from "./lib/score.ts";

const NS = "http://www.w3.org/2000/svg";
const RADIUS = { high: 62, medium: 108, low: 150 };

function node<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) {
  const element = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, String(value));
  return element;
}

/** Each kind has its own shape, so colour is not the only clue. */
function shape(item: Item): SVGElement {
  if (item.kind === "key") {
    return node("path", { d: "M-9 0a6 6 0 1 1 11 3h10v5h-4v-3h-2v3h-4v-5a6 6 0 0 1-11-3z" });
  }
  if (item.kind === "issuer") {
    if (item.frozen) return node("path", { d: "M0-12V12M-10-6L10 6M-10 6L10-6", class: "ice" });
    // A hook: the issuer can reach in and pull the asset back.
    return node("path", { d: "M2-12V4a7 7 0 0 1-14 0l4 3", class: "hook" });
  }
  return node("circle", { r: item.level === "high" ? 11 : 8 });
}

export function drawOrbit(svg: SVGSVGElement, items: Item[], complete: boolean, pick: (item: Item) => void) {
  svg.replaceChildren();
  svg.setAttribute("viewBox", "-180 -180 360 360");
  for (const r of Object.values(RADIUS)) svg.append(node("circle", { r, class: "track" }));
  // A radar sweep while the search is still going.
  if (!complete) svg.append(node("path", { d: "M0 0L0-165A165 165 0 0 1 117-117Z", class: "radar" }));
  const clean = complete && !items.some((i) => i.removable);
  if (clean) svg.append(node("path", { d: "M0-44L36-30V4C36 26 20 40 0 48C-20 40-36 26-36 4V-30Z", class: "shield" }));
  svg.append(node("circle", { r: 18, class: "core" }));

  for (const level of ["high", "medium", "low"] as const) {
    const ring = node("g", { class: `spin ${level}` });
    const here = items.filter((i) => i.level === level);
    here.forEach((item, index) => {
      const angle = (index / here.length) * 2 * Math.PI + (level === "medium" ? 0.7 : 0);
      const x = Math.cos(angle) * RADIUS[level];
      const y = Math.sin(angle) * RADIUS[level];
      const spot = node("g", { transform: `translate(${x} ${y})` });
      const dot = node("g", { class: `body ${item.level}`, tabindex: 0, role: "button", "aria-label": item.title });
      dot.dataset.id = item.id;
      // Keys are tethered to the wallet: the chain that snaps when one is removed.
      if (item.kind === "key") ring.append(node("line", { x2: x, y2: y, class: "tether", "data-tether": item.id }));
      dot.append(node("circle", { r: 18, class: "hit" }), shape(item));
      dot.style.setProperty("--dx", `${Math.cos(angle) * 160}px`);
      dot.style.setProperty("--dy", `${Math.sin(angle) * 160}px`);
      dot.addEventListener("click", () => pick(item));
      dot.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        pick(item);
      });
      spot.append(dot);
      ring.append(spot);
    });
    svg.append(ring);
  }
}
