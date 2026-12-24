/**
 * Rebuilds public/known-grants.json: every (token, spender) pair seen in an
 * approve event that the RPC server still holds. New pairs are added to the
 * existing list, so running this regularly builds up older history.
 */
import { readFile, writeFile } from "node:fs/promises";
import { xdr, Address, scValToNative } from "@stellar/stellar-sdk";
import { cursorLedger, pairKey, type Pair } from "../src/lib/approvals.ts";
import { server } from "../src/lib/chain.ts";

const file = new URL("../public/known-grants.json", import.meta.url);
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
const list = [...known.values()].sort((a, b) => pairKey(a).localeCompare(pairKey(b)));
await writeFile(file, `${JSON.stringify(list)}\n`);
console.log(`${list.length} pairs written`);
