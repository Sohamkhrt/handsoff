/** The "check before you sign" screen: paste a transaction, read what it gives away. */
import { TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { $, el } from "./dom.ts";
import { wash } from "./effects.ts";
import { short } from "./format.ts";
import { createChain, type Chain } from "./lib/chain.ts";
import { EXAMPLE_ACCOUNT, NETWORKS } from "./lib/config.ts";
import { exampleTransaction } from "./lib/example.ts";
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

export function setUpInspect() {
  const input = $<HTMLTextAreaElement>("xdr");
  const select = $<HTMLSelectElement>("xdr-network");
  const verdict = $("verdict");
  const list = $("findings");
  let run = 0;

  const clear = () => {
    run++;
    wash(null);
    verdict.textContent = "";
    verdict.className = "";
    list.replaceChildren();
    $("xdr-source").textContent = "";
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
    list.replaceChildren(
      ...found.map((f) => {
        const li = el("li", "", "arrive");
        const body = el("div");
        const title = el("div");
        title.append(el("span", f.level, `badge ${f.level}`), el("span", f.title));
        body.append(title, el("small", f.detail));
        li.append(body);
        return li;
      }),
    );
    $("xdr-source").textContent = `Sent from ${short(tx.source)}. Maximum fee ${Number(tx.fee) / 1e7} XLM. This says what the transaction asks for, not whether the app can be trusted.`;
  }

  $("inspect-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void explain();
  });
  $("xdr-example").addEventListener("click", () => {
    select.value = "testnet";
    input.value = exampleTransaction(EXAMPLE_ACCOUNT, NETWORKS.testnet.passphrase).toXDR();
    void explain();
  });
  // A result must never sit beside text it was not read from.
  input.addEventListener("input", clear);
  select.addEventListener("change", clear);
}
