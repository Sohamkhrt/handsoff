/** GET /api/check?network=testnet&address=G… : the same check as the page, as JSON. */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pair } from "../src/lib/approvals.ts";
import { createChain } from "../src/lib/chain.ts";
import { NETWORKS } from "../src/lib/config.ts";
import type { Directory } from "../src/lib/directory.ts";
import { isAddress, scan } from "../src/lib/scan.ts";
import directory from "../public/directory.json" with { type: "json" };
import testnetKnown from "../public/known-grants.json" with { type: "json" };
import mainnetKnown from "../public/known-grants.mainnet.json" with { type: "json" };

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const send = (status: number, body: unknown) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    // Public, read-only data: any site may ask.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", status === 200 ? "public, s-maxage=30" : "no-store");
    res.end(JSON.stringify(body));
  };
  if (req.method !== "GET" && req.method !== "HEAD") return send(405, { error: "Only GET is supported." });
  const query = new URL(req.url ?? "/", "http://localhost").searchParams;
  const address = query.get("address") ?? "";
  if (!isAddress(address)) return send(400, { error: "Pass ?address= with a Stellar account (G…) or contract (C…)." });
  const network = NETWORKS[query.get("network") === "mainnet" ? "mainnet" : "testnet"];
  try {
    const known: Pair[] = network.id === "mainnet" ? mainnetKnown : testnetKnown;
    const report = await scan(createChain(network), network, address, {
      quick: query.get("full") !== "1",
      known,
      directory: directory as Directory,
    });
    send(200, report);
  } catch {
    send(502, { error: "The account could not be read from the Stellar network." });
  }
}
