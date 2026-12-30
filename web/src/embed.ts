/** A small quick check for other sites to show in a frame. Read only. */
import { createChain } from "./lib/chain.ts";
import { NETWORKS } from "./lib/config.ts";
import { isAddress, scan } from "./lib/scan.ts";

const get = (id: string) => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
const address = params.get("address") ?? "";
const network = NETWORKS[params.get("network") === "mainnet" ? "mainnet" : "testnet"];
get("open").setAttribute("href", `/?network=${network.id}&address=${encodeURIComponent(address)}#check`);

if (!isAddress(address)) {
  get("score").textContent = "";
  get("verdict").textContent = "No valid address given.";
} else {
  scan(createChain(network), network, address, { quick: true }).then(
    (report) => {
      const clean = report.items.length === 0;
      get("score").textContent = String(report.score);
      get("verdict").textContent = clean ? "Nothing found in a quick check" : report.verdict;
      get("verdict").className = clean ? "" : report.verdict;
      get("detail").textContent = `${report.items.length} permissions on ${network.id}. Quick check: the full one looks further.`;
    },
    () => {
      get("score").textContent = "";
      get("verdict").textContent = "Could not check right now.";
    },
  );
}
