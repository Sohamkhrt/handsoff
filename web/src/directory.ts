/** Loads the public list once per visit. */
import type { Directory } from "./lib/directory.ts";
import type { Pair } from "./lib/approvals.ts";

const files = new Map<string, Promise<unknown>>();

function file<T>(name: string, fallback: T): Promise<T> {
  let found = files.get(name);
  if (!found) {
    found = fetch(`${import.meta.env.BASE_URL}${name}`)
      .then((res) => (res.ok ? res.json() : fallback))
      .catch(() => {
        files.delete(name); // Try again next time.
        return fallback;
      });
    files.set(name, found);
  }
  return found as Promise<T>;
}

export const directory = () => file<Directory>("directory.json", { apps: [], sites: [] });
export const knownPairs = (name: string) => file<Pair[]>(name, []);
