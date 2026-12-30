/**
 * Watches for a page asking the Freighter wallet to sign a transaction, and says
 * in plain words what it would give away. It only warns: the wallet still decides.
 */
import { TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { createChain } from "../src/lib/chain.ts";
import { NETWORKS } from "../src/lib/config.ts";
import { inspect, type Finding } from "../src/lib/inspect.ts";
import { decodeAuth } from "../src/lib/invocation.ts";

interface Request {
  source?: string;
  type?: string;
  transactionXdr?: string;
  networkPassphrase?: string;
}

const COLOUR = { high: "#ff7a70", medium: "#f0b04a", low: "#5fd08a" };
const HEADLINE = {
  high: "Stop. This hands someone power over your account or money.",
  medium: "Read this first. It moves money or acts with your permission.",
  low: "HandsOff sees no new access in this.",
};

/** A panel in its own shadow tree, so the page's styles cannot hide its words. */
function show(headline: string, level: keyof typeof COLOUR, findings: Finding[]) {
  document.getElementById("handsoff-warning")?.remove();
  const host = document.createElement("div");
  host.id = "handsoff-warning";
  const root = host.attachShadow({ mode: "closed" });
  const panel = document.createElement("div");
  panel.setAttribute("role", "alert");
  panel.style.cssText = `position:fixed;top:16px;left:16px;z-index:2147483647;width:340px;max-height:80vh;overflow:auto;padding:14px 16px;background:#161616;color:#f4f4f4;border:3px solid ${COLOUR[level]};border-radius:10px;font:14px/1.45 system-ui,sans-serif;text-align:left`;
  const add = (tag: string, text: string, style = "") => {
    const node = document.createElement(tag);
    node.textContent = text;
    node.style.cssText = style;
    panel.append(node);
    return node;
  };
  add("strong", "HandsOff", "display:block;opacity:.7");
  add("p", headline, `margin:6px 0;font-size:16px;font-weight:600;color:${COLOUR[level]}`);
  for (const f of findings.slice(0, 8)) add("p", f.title, "margin:4px 0");
  const close = add("button", "Close", "margin-top:8px;padding:6px 12px;cursor:pointer");
  close.addEventListener("click", () => host.remove());
  root.append(panel);
  document.documentElement.append(host);
}

async function explain(request: Request) {
  const network = request.networkPassphrase === NETWORKS.mainnet.passphrase || !request.networkPassphrase ? NETWORKS.mainnet : NETWORKS.testnet;
  const parsed = TransactionBuilder.fromXDR(request.transactionXdr!, network.passphrase);
  const tx: Transaction = "innerTransaction" in parsed ? parsed.innerTransaction : parsed;
  const chain = createChain(network);
  const call = tx.operations.find((o) => o.type === "invokeHostFunction");
  const auth = !call ? [] : call.auth?.length ? decodeAuth(call.auth) : await chain.simulateAuth(tx).catch(() => undefined);
  const findings = await inspect(tx, auth, (token) => chain.tokenInfo(tx.source, token).catch(() => undefined));
  const level = findings[0]?.level ?? "low";
  show(HEADLINE[level], level, findings);
}

window.addEventListener("message", (event) => {
  const data = event.data as Request | undefined;
  if (event.source !== window || data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
  if (data.type !== "SUBMIT_TRANSACTION" || typeof data.transactionXdr !== "string") return;
  explain(data).catch(() => show("HandsOff could not read this transaction. Be careful.", "medium", []));
});
