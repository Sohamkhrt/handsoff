import { hi, patterns } from "./hi.ts";

/** Returns the Hindi for a line, keeping the spaces around it, or the line unchanged. */
export function translate(line: string): string {
  const [, before = "", text = "", after = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(line)!;
  if (!text) return line;
  const flat = text.replace(/\s+/g, " ");
  const exact = Object.hasOwn(hi, flat) ? hi[flat] : undefined;
  if (exact) return before + exact + after;
  for (const [pattern, template, again = []] of patterns) {
    const match = pattern.exec(flat);
    if (!match) continue;
    const filled = template.replace(/\$(\d)/g, (_, n) => (again.includes(Number(n)) ? translate(match[Number(n)]!) : match[Number(n)]!));
    return before + filled + after;
  }
  return line;
}
