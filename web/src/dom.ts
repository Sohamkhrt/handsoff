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

/** A list shows either its rows or one line saying there is nothing. */
export function fill(list: HTMLElement, rows: HTMLElement[], empty: string) {
  list.replaceChildren(...(rows.length ? rows : [row(empty, "")]));
}

export function link(text: string, href: string) {
  const node = el("a", text);
  node.href = href;
  node.target = "_blank";
  node.rel = "noreferrer";
  return node;
}

/** Saves text as a file, without sending it anywhere. */
export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const node = el("a");
  node.href = url;
  node.download = name;
  node.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads and writes browser storage, which can be switched off. */
export function stored<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
}

export function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Nothing is lost that the page needs right now.
  }
}

/** Tabs with arrow-key movement, as screen reader users expect. */
export function setUpTabs(list: HTMLElement) {
  const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const show = (tab: HTMLButtonElement) => {
    for (const t of tabs) {
      t.setAttribute("aria-selected", String(t === tab));
      t.tabIndex = t === tab ? 0 : -1;
      $(t.getAttribute("aria-controls")!).hidden = t !== tab;
    }
  };
  for (const [i, tab] of tabs.entries()) {
    tab.addEventListener("click", () => show(tab));
    tab.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      const next = tabs[(i + step + tabs.length) % tabs.length]!;
      show(next);
      next.focus();
    });
  }
}
