/**
 * Rebuilds the known-grants list (`npm run index`, or `npm run index -- mainnet`): every (token, spender) pair seen in an
 * approve event that the RPC server still holds. New pairs are added to the
 * existing list, so running this regularly builds up older history.
 */
import { readFile, writeFile } from "node:fs/promises";
import { xdr, Address, scValToNative } from "@stellar/stellar-sdk";
import { cursorLedger, pairKey, type Pair } from "../src/lib/approvals.ts";
import { createChain } from "../src/lib/chain.ts";
import { EXAMPLE_ACCOUNT, NETWORKS } from "../src/lib/config.ts";

const network = NETWORKS[process.argv[2] === "mainnet" ? "mainnet" : "testnet"];
const { server, readAllowance } = createChain(network);
const file = new URL(`../public/${network.knownGrants}`, import.meta.url);
const known = new Map<string, Pair>();
try {
  for (const p of JSON.parse(await readFile(file, "utf8")) as Pair[]) known.set(pairKey(p), p);
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
}

const topic = xdr.ScVal.scvSymbol("approve").toXDR("base64");
const filters = [{ type: "contract" as const, topics: [[topic, "**"]] }];
const { oldestLedger, latestLedger } = await server.getHealth();
let page = await server.getEvents({ startLedger: oldestLedger + 50, filters, limit: 1000 });
for (let pages = 1; pages <= 2000; pages++) {
  for (const e of page.events) {
    const spenderVal = e.topic[2];
    if (!e.contractId || !spenderVal) continue;
    try {
      // Only well-formed token events: a spender address and an (amount, expiry) value.
      const value: unknown = scValToNative(e.value);
      if (!Array.isArray(value) || typeof value[0] !== "bigint" || value[0] === 0n) continue;
      const pair = { token: e.contractId.contractId(), spender: Address.fromScVal(spenderVal).toString() };
      known.set(pairKey(pair), pair);
    } catch {
      continue;
    }
  }
  if (!page.cursor || cursorLedger(page.cursor) >= latestLedger) break;
  if (pages % 25 === 0) console.log(`page ${pages}, ledger ${cursorLedger(page.cursor)}, ${known.size} pairs`);
  page = await server.getEvents({ cursor: page.cursor, filters, limit: 1000 });
}
// Some contracts emit "approve" but their allowance() is not a token allowance.
// Drop those, one probe per token. Network errors keep the token on the list.
const probes = new Map<string, Pair>();
for (const p of known.values()) probes.set(p.token, p);
const notTokens = new Set<string>();
const queue = [...probes.values()];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      try {
        await readAllowance(EXAMPLE_ACCOUNT, p);
      } catch (e) {
        if (e instanceof Error && e.message === "allowance() did not return an integer") notTokens.add(p.token);
      }
    }
  }),
);
for (const [key, p] of known) if (notTokens.has(p.token)) known.delete(key);
console.log(`dropped ${notTokens.size} contracts that are not tokens`);

const list = [...known.values()].sort((a, b) => pairKey(a).localeCompare(pairKey(b)));
await writeFile(file, `${JSON.stringify(list)}\n`);
console.log(`${list.length} pairs written`);
