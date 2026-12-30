/** Fills in the parts of the help page that come from the code, so they cannot drift apart. */
import { $, el } from "./dom.ts";
import { score, type Item } from "./lib/score.ts";

export function setUpHelp() {
  const item = (kind: Item["kind"], level: Item["level"]): Item => ({ id: "", kind, level, title: "", reason: "", removable: true });
  const rows: [string, Item["kind"]][] = [["An app's approval", "app"], ["An extra signing key", "key"], ["An issuer's power", "issuer"]];
  $("score-table").replaceChildren(
    ...rows.map(([name, kind]) => {
      const tr = el("tr");
      const head = el("th", name);
      head.scope = "row";
      tr.append(head, ...(["high", "medium", "low"] as const).map((level) => el("td", `−${100 - score([item(kind, level)])}`)));
      return tr;
    }),
  );
  document.querySelectorAll(".origin").forEach((node) => (node.textContent = location.origin));
}
