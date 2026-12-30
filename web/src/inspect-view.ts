/** The "check before you sign" screen: paste a transaction, read what it gives away. */
import { TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { $, el } from "./dom.ts";
import { wash } from "./effects.ts";
import { play, tabVerdict } from "./flair.ts";
import { short } from "./format.ts";
import { createChain, type Chain } from "./lib/chain.ts";
import { EXAMPLE_ACCOUNT, NETWORKS } from "./lib/config.ts";
import { airdropScam, exampleTransaction, safeExample, takeoverScam } from "./lib/example.ts";
import { inspect, type Finding } from "./lib/inspect.ts";
import { decodeAuth, type Authorization } from "./lib/invocation.ts";

const HEADLINE = {
  high: "Stop. This hands someone power over your account or money.",
  medium: "Read this first. It moves money or acts with your permission.",
  low: "This hands out no new access.",
};

/** The permissions in the transaction itself, or else what a trial run says it would ask for. */
async function authorizations(chain: Chain, tx: Transaction): Promise<Authorization[] | undefined> {
  const op = tx.operations.find((o) => o.type === "invokeHostFunction");
  if (!op) return [];
  if (op.auth?.length) return decodeAuth(op.auth);
  return chain.simulateAuth(tx).catch(() => undefined);
}

/** A full-screen warning that takes a deliberate hold to get past. */
function setUpAlarm() {
  const alarm = $<HTMLDialogElement>("alarm");
  const hold = $<HTMLButtonElement>("alarm-hold");
  let timer = 0;
  const start = () => {
    if (timer) return;
    hold.classList.add("holding");
    timer = window.setTimeout(() => alarm.close(), 1500);
  };
  const stop = () => {
    clearTimeout(timer);
    timer = 0;
    hold.classList.remove("holding");
  };
  hold.addEventListener("pointerdown", start);
  for (const event of ["pointerup", "pointerleave", "pointercancel", "blur"]) hold.addEventListener(event, stop);
  hold.addEventListener("keydown", (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    start();
  });
  hold.addEventListener("keyup", stop);
  alarm.addEventListener("close", stop);
  return (plain: string) => {
    $("alarm-plain").textContent = plain;
    alarm.showModal();
  };
}

export function setUpInspect() {
  const input = $<HTMLTextAreaElement>("xdr");
  const select = $<HTMLSelectElement>("xdr-network");
  const verdict = $("verdict");
  const list = $("findings");
  const alarm = setUpAlarm();
  let run = 0;

  const clear = () => {
    run++;
    wash(null);
    verdict.textContent = "";
    verdict.className = "";
    list.replaceChildren();
    $("xdr-source").textContent = "";
    $("plain").textContent = "";
    $("leaving").hidden = true;
  };

  async function explain() {
    clear();
    const current = run;
    const network = NETWORKS[select.value === "mainnet" ? "mainnet" : "testnet"];
    let tx: Transaction;
    try {
      const parsed = TransactionBuilder.fromXDR(input.value.trim(), network.passphrase);
      tx = "innerTransaction" in parsed ? parsed.innerTransaction : parsed;
    } catch {
      verdict.textContent = "That is not a Stellar transaction. Paste the base64 text (XDR) your wallet or app shows.";
      return;
    }
    verdict.textContent = "Reading…";
    verdict.className = "summary checking";
    const chain = createChain(network);
    const auth = await authorizations(chain, tx);
    const found: Finding[] = await inspect(tx, auth, (token) => chain.tokenInfo(tx.source, token).catch(() => undefined));
    if (current !== run) return;
    const level = found[0]?.level ?? "low";
    verdict.textContent = HEADLINE[level];
    verdict.className = `summary ${level}`;
    wash(level, verdict);
    play(level === "high" ? "DANGER" : level === "medium" ? "CAREFUL" : "SAFE");
    tabVerdict(level === "high" ? "DANGER" : level === "medium" ? "CAREFUL" : "SAFE");
    const plain = found.find((f) => f.plain)?.plain;
    $("plain").textContent = plain ?? "";
    // Show value walking out of the wallet when the transaction would let it.
    const leaving = found.find((f) => f.leaves);
    $("leaving").hidden = !leaving;
    $("leaving-what").textContent = leaving?.leaves ?? "";
    list.replaceChildren(
      ...found.map((f, i) => {
        const li = el("li", "", "arrive");
        li.style.setProperty("--i", String(found.length - 1 - i));
        const body = el("div");
        const title = el("div");
        title.append(el("span", f.level, `badge ${f.level}`), el("span", f.title));
        body.append(title, el("small", f.detail));
        li.append(body);
        return li;
      }),
    );
    $("xdr-source").textContent = `Sent from ${short(tx.source)}. Maximum fee ${Number(tx.fee) / 1e7} XLM. This says what the transaction asks for, not whether the app can be trusted.`;
    if (level === "high") alarm(plain ?? HEADLINE.high);
  }

  $("inspect-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void explain();
  });
  const examples = {
    "xdr-example": exampleTransaction,
    "xdr-airdrop": airdropScam,
    "xdr-takeover": takeoverScam,
    "xdr-safe": safeExample,
  };
  for (const [id, build] of Object.entries(examples)) {
    $(id).addEventListener("click", () => {
      select.value = "testnet";
      input.value = build(EXAMPLE_ACCOUNT, NETWORKS.testnet.passphrase).toXDR();
      void explain();
    });
  }
  // A transaction saved as a text file can be dropped straight onto the box.
  input.addEventListener("dragover", (event) => {
    event.preventDefault();
    input.classList.add("over");
  });
  input.addEventListener("dragleave", () => input.classList.remove("over"));
  input.addEventListener("drop", async (event) => {
    event.preventDefault();
    input.classList.remove("over");
    const file = event.dataTransfer?.files[0];
    const text = file ? await file.slice(0, 200_000).text() : event.dataTransfer?.getData("text");
    if (!text) return;
    input.value = text.trim();
    void explain();
  });
  // A result must never sit beside text it was not read from.
  input.addEventListener("input", clear);
  select.addEventListener("change", clear);
}
