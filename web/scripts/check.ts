/** Command-line check: `npm run check -- G… --network testnet [--json] [--quick]`. */
import { readFile } from "node:fs/promises";
import type { Pair } from "../src/lib/approvals.ts";
import { createChain } from "../src/lib/chain.ts";
import { NETWORKS } from "../src/lib/config.ts";
import type { Directory } from "../src/lib/directory.ts";
import { isAddress, scan } from "../src/lib/scan.ts";

const args = process.argv.slice(2);
const address = args.find((a) => isAddress(a));
const at = args.indexOf("--network");
const id = at >= 0 && args[at + 1] === "mainnet" ? "mainnet" : "testnet";

if (!address) {
  console.error("Usage: npm run check -- <G… or C… address> [--network testnet|mainnet] [--json] [--quick]");
  process.exit(2);
}

const load = async <T>(name: string) => JSON.parse(await readFile(new URL(`../public/${name}`, import.meta.url), "utf8")) as T;
const network = NETWORKS[id];
const report = await scan(createChain(network), network, address, {
  quick: args.includes("--quick"),
  known: await load<Pair[]>(network.knownGrants),
  directory: await load<Directory>("directory.json"),
});

if (args.includes("--json")) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`${report.verdict}  score ${report.score}/100  (${report.network})\n${report.worstCase}\n`);
  for (const item of report.items) console.log(`  [${item.level}] ${item.title}: ${item.reason}`);
  if (report.gaps.length) console.log(`\nNot covered:\n  ${report.gaps.join("\n  ")}`);
}
// Lets scripts and CI act on the result.
process.exitCode = report.verdict === "DANGER" ? 1 : 0;
