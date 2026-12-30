/** The whole page takes on the colour of a result, spreading out from where it is announced. */
import { $ } from "./dom.ts";
import type { Level } from "./lib/risk.ts";

export function wash(level: Level | null, from?: HTMLElement) {
  const node = $("wash");
  // Repeat renders of the same verdict must not replay the flood.
  if ((node.dataset.level ?? "") === (level ?? "")) return;
  if (level === null) {
    delete node.dataset.level;
    return;
  }
  const box = from?.getBoundingClientRect();
  node.style.setProperty("--x", `${box ? box.left + box.width / 2 : innerWidth / 2}px`);
  node.style.setProperty("--y", `${box ? box.top + box.height / 2 : innerHeight / 3}px`);
  delete node.dataset.level;
  void node.offsetWidth; // restart the animation
  node.dataset.level = level;
}
