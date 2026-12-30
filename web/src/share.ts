/** Take the result away: a picture of the score, a badge for a clean wallet, or plain text. */
import { short } from "./format.ts";
import { grade, score, type Item } from "./lib/score.ts";

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  const c = element.getContext("2d")!;
  c.fillStyle = "#161616";
  c.fillRect(0, 0, width, height);
  c.textAlign = "center";
  return { element, c };
}

function save(element: HTMLCanvasElement, name: string) {
  const link = document.createElement("a");
  link.href = element.toDataURL("image/png");
  link.download = name;
  link.click();
}

export function downloadCard(address: string, network: string, items: Item[], date: string) {
  const { element, c } = canvas(1200, 630);
  const colour = { DANGER: "#ff7a70", CAREFUL: "#f0b04a", SAFE: "#5fd08a" }[grade(items)];
  c.fillStyle = "#c3bbe9";
  c.font = "34px system-ui";
  c.fillText(`HandsOff · ${short(address)} · ${network}`, 600, 90);
  c.fillStyle = colour;
  c.font = "600 260px monospace";
  c.fillText(String(score(items)), 600, 370);
  c.font = "600 64px system-ui";
  c.fillText(grade(items), 600, 470);
  c.fillStyle = "#a3a3a8";
  c.font = "30px system-ui";
  const count = (kind: Item["kind"]) => items.filter((i) => i.kind === kind).length;
  c.fillText(`Approvals ${count("app")}   Extra keys ${count("key")}   Issuer powers ${count("issuer")}`, 600, 540);
  c.fillText(`Checked ${date}. Some older approvals may be missing.`, 600, 590);
  save(element, "handsoff-score.png");
}

export function downloadBadge(address: string, date: string) {
  const { element, c } = canvas(600, 600);
  c.strokeStyle = "#5fd08a";
  c.lineWidth = 16;
  c.beginPath();
  c.arc(300, 250, 150, 0, Math.PI * 2);
  c.stroke();
  c.beginPath();
  c.moveTo(230, 255);
  c.lineTo(285, 310);
  c.lineTo(375, 200);
  c.stroke();
  c.fillStyle = "#f4f4f4";
  c.font = "600 36px system-ui";
  c.fillText("No removable access found", 300, 470);
  c.fillStyle = "#a3a3a8";
  c.font = "24px system-ui";
  c.fillText(`${short(address)} · HandsOff · ${date}`, 300, 520);
  save(element, "handsoff-clean-badge.png");
}
