/** Verdict extras: confetti, shredding, tab icon and optional sounds. */
import { $ } from "./dom.ts";
import type { Grade } from "./lib/score.ts";

export const still = () =>
  document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;

const COLOURS: Record<Grade, string> = { DANGER: "#ff7a70", CAREFUL: "#f0b04a", SAFE: "#5fd08a" };
const TITLE = document.title;

/** The tab itself shows the verdict, so it is visible from another tab. */
export function tabVerdict(verdict: Grade | null) {
  const colour = verdict ? COLOURS[verdict] : "#9a86ee";
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="none" stroke="${colour}" stroke-width="5"/><circle cx="16" cy="16" r="4" fill="${colour}"/></svg>`;
  $<HTMLLinkElement>("icon").href = `data:image/svg+xml,${encodeURIComponent(icon)}`;
  document.title = verdict ? `${verdict} · HandsOff` : TITLE;
}

export function confetti() {
  if (still()) return;
  const box = document.createElement("div");
  box.className = "confetti";
  box.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 70; i++) {
    const piece = document.createElement("i");
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = ["#5fd08a", "#9a86ee", "#c3bbe9", "#f0b04a"][i % 4]!;
    piece.style.animationDelay = `${Math.random() * 500}ms`;
    piece.style.animationDuration = `${1600 + Math.random() * 1200}ms`;
    box.append(piece);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 3500);
}

/** Cuts a removed row into strips that drop away. */
export function shred(row: HTMLElement) {
  if (still()) return;
  const box = row.getBoundingClientRect();
  for (let i = 0; i < 9; i++) {
    const strip = row.cloneNode(true) as HTMLElement;
    strip.removeAttribute("data-key");
    strip.className = "strip";
    strip.setAttribute("aria-hidden", "true");
    strip.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;clip-path:inset(0 ${(8 - i) * 11.1}% 0 ${i * 11.1}%);--turn:${(Math.random() - 0.5) * 30}deg;animation-delay:${i * 30}ms`;
    document.body.append(strip);
    setTimeout(() => strip.remove(), 1500);
  }
  row.style.visibility = "hidden";
}

let audio: AudioContext | undefined;
let sounds = false;

export function toggleSounds(): boolean {
  sounds = !sounds;
  if (sounds) audio ??= new AudioContext();
  return sounds;
}

export function play(kind: Grade | "revoke") {
  if (!sounds || !audio) return;
  const notes = { DANGER: [220, 165], CAREFUL: [330, 294], SAFE: [523, 659, 784], revoke: [440, 660] }[kind];
  notes.forEach((frequency, i) => {
    const tone = audio!.createOscillator();
    const volume = audio!.createGain();
    const at = audio!.currentTime + i * 0.14;
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.08, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.25);
    tone.connect(volume).connect(audio!.destination);
    tone.start(at);
    tone.stop(at + 0.26);
  });
}
