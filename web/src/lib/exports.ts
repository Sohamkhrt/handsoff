/** Files to take away: a spreadsheet of what was found, and calendar reminders. */
import type { Item } from "./score.ts";

/** Quotes every cell, and stops spreadsheets running a token name as a formula. */
const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;

export function toCsv(address: string, network: string, items: Item[], date: string): string {
  const rows = [["account", "network", "checked", "type", "risk", "permission", "why", "removable", "id"]];
  for (const i of items) {
    rows.push([address, network, date, i.kind, i.level, i.title, i.reason, i.removable ? "yes" : "no", i.id]);
  }
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");
const escape = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");

/** A calendar file reminding the owner to look at a long-lived approval again. */
export function reminder(title: string, detail: string, when: Date, now = new Date()): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HandsOff//EN",
    "BEGIN:VEVENT",
    `UID:${stamp(now)}-${when.getTime()}@handsoff`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(when)}`,
    "DURATION:PT15M",
    `SUMMARY:${escape(title)}`,
    `DESCRIPTION:${escape(detail)}`,
    "BEGIN:VALARM",
    "TRIGGER:PT0S",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escape(title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}
