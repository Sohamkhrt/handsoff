/**
 * Translates what is on screen, so the rest of the code is written once, in English.
 * A line with no translation stays in English.
 */
import { $, store, stored } from "../dom.ts";
import { translate } from "./translate.ts";

const ATTRIBUTES = ["placeholder", "aria-label", "title", "data-meaning"];
/** English text behind each translated node, and what was written there. */
const texts = new WeakMap<Text, { english: string; shown: string }>();
const attributes = new WeakMap<Element, Map<string, { english: string; shown: string }>>();
let language: "en" | "hi" = "en";

function textNode(node: Text) {
  if (node.parentElement?.closest("script, style, pre, code, textarea, [translate='no']")) return;
  const seen = texts.get(node);
  const english = seen && node.data === seen.shown ? seen.english : node.data;
  const wanted = language === "en" ? english : translate(english);
  if (wanted !== english) texts.set(node, { english, shown: wanted });
  if (node.data !== wanted) node.data = wanted;
}

function element(node: Element) {
  for (const name of ATTRIBUTES) {
    const value = node.getAttribute(name);
    if (value === null) continue;
    const seen = attributes.get(node)?.get(name);
    const english = seen && value === seen.shown ? seen.english : value;
    const wanted = language === "en" ? english : translate(english);
    if (wanted !== english) {
      const map = attributes.get(node) ?? new Map();
      attributes.set(node, map.set(name, { english, shown: wanted }));
    }
    if (value !== wanted) node.setAttribute(name, wanted);
  }
}

function walk(root: Node) {
  if (root instanceof Text) return textNode(root);
  if (!(root instanceof Element)) return;
  element(root);
  root.childNodes.forEach(walk);
}

function use(next: "en" | "hi") {
  language = next;
  document.documentElement.lang = next;
  walk(document.body);
}

export function setUpLanguage() {
  const select = $<HTMLSelectElement>("language");
  const observer = new MutationObserver((changes) => {
    if (language === "en") return;
    for (const change of changes) {
      if (change.type === "characterData") textNode(change.target as Text);
      else if (change.type === "attributes") element(change.target as Element);
      else change.addedNodes.forEach(walk);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  select.addEventListener("change", () => {
    const next = select.value === "hi" ? "hi" : "en";
    store("handsoff:language", next);
    use(next);
  });
  const saved = stored<string>("handsoff:language", new URLSearchParams(location.search).get("lang") ?? "en");
  select.value = saved === "hi" ? "hi" : "en";
  if (saved === "hi") use("hi");
}
