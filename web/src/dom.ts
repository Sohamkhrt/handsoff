/** Small DOM helpers. Token names and asset codes come from strangers, so text is never parsed as HTML. */
import type { Risk } from "./lib/risk.ts";

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

export function row(title: string, detail: string, risk?: Risk, ...controls: HTMLElement[]): HTMLLIElement {
  const li = el("li");
  const body = el("div");
  body.append(el("div", title), el("small", detail));
  if (risk) {
    li.dataset.level = risk.level;
    const line = el("div");
    line.append(el("span", risk.level, `badge ${risk.level}`), el("small", risk.reason));
    body.append(line);
  }
  li.append(body, ...controls);
  return li;
}
