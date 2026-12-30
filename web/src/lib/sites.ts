/** Checks a website address before you connect a wallet to it. */
import type { Note } from "./health.ts";

export interface KnownSite {
  domain: string;
  name: string;
}

export function hostOf(input: string): string | undefined {
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
    return url.hostname.includes(".") ? url.hostname.replace(/^www\./, "") : undefined;
  } catch {
    return undefined;
  }
}

/** Edit distance, to spot one or two changed letters. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]!;
}

const belongs = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
const name = (domain: string) => domain.split(".").slice(0, -1).join(".");

export function siteNotes(host: string, known: KnownSite[], blocked: boolean | undefined): Note[] {
  const notes: Note[] = [];
  const add = (level: Note["level"], title: string, detail: string) => notes.push({ level, title, detail });
  if (blocked) add("high", "Reported as unsafe", "StellarExpert lists this domain as blocked. Do not connect or sign anything.");
  const official = known.find((k) => belongs(host, k.domain));
  if (official && !blocked) add("low", `This is ${official.name}'s own domain`, `${official.domain} is on the public list. That does not make every page safe.`);
  if (!official) {
    const imitated = known.find((k) => {
      const [mine, theirs] = [name(host), name(k.domain)];
      return distance(mine, theirs) <= (theirs.length > 6 ? 2 : 1) || host.includes(`${k.domain}.`) || (theirs.length > 4 && mine.includes(theirs));
    });
    if (imitated) add("high", `Looks like ${imitated.domain}, but is not`, `If you meant ${imitated.name}, type ${imitated.domain} yourself.`);
    if (/(^|\.)xn--/.test(host)) add("high", "Uses look-alike foreign letters", "The address may be imitating another with characters that look the same.");
    if (/airdrop|claim|bonus|reward|giveaway|verify|recover|wallet-?connect|validate/.test(host)) {
      add("medium", "The name uses words common in scams", "Offers to claim rewards or verify a wallet are a frequent trick.");
    }
    if (!notes.length) add("medium", "Not on any list we have", "That is not proof of anything. Only continue if you got the link from a source you trust.");
  }
  if (blocked === undefined) add("low", "The blocked list could not be reached", "This result leaves out StellarExpert's list.");
  return notes;
}
