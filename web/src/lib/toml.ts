/** Just enough of stellar.toml (SEP-1): the federation server and the listed currencies. */

export interface StellarToml {
  federationServer?: string;
  currencies: { code?: string; issuer?: string }[];
}

export function parseToml(text: string): StellarToml {
  const result: StellarToml = { currencies: [] };
  let section = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const header = /^\[\[?\s*([A-Za-z_.]+)\s*\]\]?/.exec(line);
    if (header) {
      section = header[1]!;
      if (section === "CURRENCIES") result.currencies.push({});
      continue;
    }
    const pair = /^([A-Za-z_]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(line);
    if (!pair) continue;
    const [, key, double, single] = pair;
    const value = double ?? single ?? "";
    if (!section && key === "FEDERATION_SERVER") result.federationServer = value;
    const currency = result.currencies.at(-1);
    if (section === "CURRENCIES" && currency && (key === "code" || key === "issuer")) currency[key] = value;
  }
  return result;
}

/** A home domain comes from a stranger, so only a bare host name is ever fetched. */
export const isHostName = (domain: string) => /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain);

export async function fetchToml(domain: string): Promise<StellarToml> {
  if (!isHostName(domain)) throw new Error("That is not a domain name.");
  const res = await fetch(`https://${domain}/.well-known/stellar.toml`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${domain} has no stellar.toml`);
  return parseToml(await res.text());
}

/** Does the domain the issuer claims also claim the asset? */
export async function verifyDomain(domain: string, code: string, issuer: string): Promise<"verified" | "not-listed" | "unreachable"> {
  try {
    const toml = await fetchToml(domain);
    return toml.currencies.some((c) => c.issuer === issuer && (!c.code || c.code === code)) ? "verified" : "not-listed";
  } catch {
    return "unreachable";
  }
}

/** Turns "name*domain.com" into an account address (SEP-2). */
export async function resolveName(name: string): Promise<{ address: string; memo?: string }> {
  const [user, domain, extra] = name.split("*");
  if (!user || !domain || extra !== undefined) throw new Error("A Stellar name looks like name*domain.com.");
  const { federationServer } = await fetchToml(domain);
  if (!federationServer?.startsWith("https://")) throw new Error(`${domain} does not offer Stellar names.`);
  const res = await fetch(`${federationServer}?type=name&q=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${domain} does not know ${user}.`);
  const body = (await res.json()) as { account_id?: string; memo?: string };
  if (!body.account_id) throw new Error(`${domain} does not know ${user}.`);
  return { address: body.account_id, memo: body.memo };
}
