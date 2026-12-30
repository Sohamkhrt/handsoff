/** A short, ordered plan for a wallet that may be in trouble. */
import { $, el } from "./dom.ts";

export interface Situation {
  address: string;
  approvals: number;
  keys: number;
  offers?: number;
}

let situation: Situation | undefined;

interface Step {
  title: string;
  detail: string;
  link?: [string, string];
  done?: boolean;
}

function steps(leaked: boolean): Step[] {
  const s = situation;
  const checked: Step = {
    title: s ? "Your wallet has been checked" : "Check your wallet",
    detail: s ? "The counts below come from that check." : "Connect it or paste its address, so the steps below can count what is there.",
    link: ["Open the checker", "#check"],
    done: s !== undefined,
  };
  const count = (n: number | undefined, text: string) => (n === undefined ? text : n === 0 ? `${text} None found.` : `${text} ${n} found.`);
  const revoke: Step = { title: "Remove app approvals", detail: count(s?.approvals, "Use Fix everything risky, or tick them one by one."), link: ["Go to approvals", "#check"], done: s?.approvals === 0 };
  const keys: Step = { title: "Remove signing keys you did not add", detail: count(s?.keys, "A key you do not recognise is the most urgent thing here."), link: ["Go to keys", "#check"], done: s?.keys === 0 };
  const offers: Step = { title: "Cancel open offers", detail: count(s?.offers, "An offer can still be taken while you are dealing with this."), link: ["Go to Account health", "#check"], done: s?.offers === 0 };
  if (!leaked) return [checked, revoke, keys, offers, { title: "Tell the people who need to know", detail: "Note the app or website, keep your receipts, and warn others who may have used it." }];
  return [
    { title: "Act now, on a device you trust", detail: "Whoever has your key can do everything you can. Removing approvals does not stop them. Moving your money does." },
    { title: "Make a new wallet", detail: "Create it in your wallet app with a new recovery phrase, written down offline. Do not reuse the old one." },
    { title: "Move your money first", detail: "Cancel offers, then send your most valuable assets to the new wallet, XLM last. Add the same trustlines there before sending." },
    { title: "Check the old wallet for a second key", detail: "If another key can already sign alone, you may be racing it. Move everything at once if your wallet allows.", link: ["Open the checker", "#check"] },
    { title: "Stop using the old wallet", detail: "Tell anyone who pays you the new address. Never send money back to the old one." },
  ];
}

function render() {
  const leaked = document.querySelector<HTMLInputElement>('#rescue-kind input:checked')?.value === "key";
  $("rescue-steps").replaceChildren(
    ...steps(leaked).map((step) => {
      const li = el("li", "", step.done ? "done" : "");
      li.append(el("h3", step.title), el("p", step.detail));
      if (step.link && !step.done) {
        const a = el("a", step.link[0]);
        a.href = step.link[1];
        li.append(a);
      }
      return li;
    }),
  );
}

export function updateRescue(next: Situation | undefined) {
  situation = next;
  render();
}

export function setUpRescue() {
  $("rescue-kind").addEventListener("change", render);
  render();
}
