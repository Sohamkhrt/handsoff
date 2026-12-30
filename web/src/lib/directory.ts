/** The public list of known apps and official websites, in `public/directory.json`. */
import type { KnownSite } from "./sites.ts";

export interface Directory {
  apps: { id: string; network: "testnet" | "mainnet"; name: string; source: string }[];
  sites: KnownSite[];
}

export const appName = (directory: Directory | undefined, network: string, id: string) =>
  directory?.apps.find((a) => a.id === id && a.network === network)?.name;
