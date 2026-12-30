/** A cartoon of the worst case, using the account's own findings. Nothing is sent anywhere. */
import { $ } from "./dom.ts";
import { worstCase, type Item } from "./lib/score.ts";

export function playReplay(items: Item[]) {
  const box = $("replay");
  // The same order of threats as the sentence underneath.
  const bad =
    items.find((i) => i.kind === "key" && i.level === "high") ??
    items.find((i) => i.kind === "app" && i.level === "high") ??
    items.find((i) => i.removable);
  box.hidden = false;
  box.classList.remove("playing");
  void box.offsetWidth;
  box.classList.add("playing");
  $("replay-who").textContent = !bad ? "No one" : bad.kind === "key" ? "Extra key" : "Approved app";
  $("replay-what").textContent = bad?.kind === "app" ? `${bad.amount} ${bad.asset}` : bad ? "Everything" : "Nothing";
  $("replay-line").textContent = worstCase(items);
  box.classList.toggle("harmless", !bad);
  box.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
