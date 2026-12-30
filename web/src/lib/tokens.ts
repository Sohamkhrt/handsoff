/** Well-known mainnet assets, and names that imitate them. Each issuer's home domain was read from Horizon. */

export interface KnownAsset {
  code: string;
  issuer: string;
  domain: string;
}

export const KNOWN_ASSETS: KnownAsset[] = [
  { code: "USDC", issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN", domain: "circle.com" },
  { code: "EURC", issuer: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2", domain: "circle.com" },
  { code: "AQUA", issuer: "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA", domain: "aqua.network" },
  { code: "yXLM", issuer: "GARDNV3Q7YGT4AKSDF25LT32YSCCW4EV22Y2TV3I2PU2MMXJTEDL5T55", domain: "ultracapital.xyz" },
];

/** Folds characters that look alike, so "USD0" and "USDC" style tricks compare equal. */
export const looksLike = (code: string) =>
  code.toUpperCase().replace(/0/g, "O").replace(/1|L/g, "I").replace(/5/g, "S").replace(/VV/g, "W");

export interface Imitation {
  level: "high" | "medium";
  text: string;
}

/** Warns when an asset's name matches or imitates a well-known one from a different issuer. */
export function imitation(code: string, issuer: string, network: "testnet" | "mainnet"): Imitation | undefined {
  // Testnet is full of test copies, so a warning there would only be noise.
  if (network !== "mainnet") return undefined;
  if (code.toUpperCase() === "XLM") return { level: "high", text: "Real XLM has no issuer. This is a different asset using its name." };
  const real = KNOWN_ASSETS.find((a) => looksLike(a.code) === looksLike(code));
  if (!real || KNOWN_ASSETS.some((a) => a.issuer === issuer && a.code === code)) return undefined;
  return code === real.code
    ? { level: "medium", text: `Same name as ${real.code} from ${real.domain}, but a different issuer.` }
    : { level: "high", text: `Looks like ${real.code} from ${real.domain}, but it is not.` };
}
