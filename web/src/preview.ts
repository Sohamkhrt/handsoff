/** Shows what a transaction will do, and its fee, before the wallet is asked to sign. */
import { $, el } from "./dom.ts";
import type { Preview } from "./lib/chain.ts";

export function approve({ lines, fee, network }: Preview): Promise<boolean> {
  const dialog = $<HTMLDialogElement>("preview");
  $("preview-lines").replaceChildren(...lines.map((line) => el("li", line)));
  $("preview-fee").textContent = `Network fee: up to ${fee} XLM, on ${network}.`;
  dialog.returnValue = "no";
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes"), { once: true }));
}
