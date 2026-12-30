/** Settings kept in this browser: sound, motion, and installing as an app. */
import { $, store, stored } from "./dom.ts";
import { play, toggleSounds } from "./flair.ts";

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
}

function motion(off: boolean) {
  document.documentElement.dataset.motion = off ? "off" : "on";
  $("motion").textContent = off ? "Motion off" : "Motion on";
  $("motion").setAttribute("aria-pressed", String(off));
}

export function setUpPrefs() {
  $("sound").addEventListener("click", () => {
    const on = toggleSounds();
    $("sound").textContent = on ? "Sounds on" : "Sounds off";
    $("sound").setAttribute("aria-pressed", String(on));
    if (on) play("SAFE");
  });

  let off = stored("handsoff:still", false);
  motion(off);
  $("motion").addEventListener("click", () => {
    off = !off;
    store("handsoff:still", off);
    motion(off);
  });

  let prompt: InstallPrompt | undefined;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    prompt = event as InstallPrompt;
    $("install").hidden = false;
  });
  $("install").addEventListener("click", async () => {
    await prompt?.prompt();
    $("install").hidden = true;
  });

  // Close the menu when attention moves elsewhere.
  const menu = $<HTMLDetailsElement>("prefs");
  document.addEventListener("click", (event) => {
    if (menu.open && !menu.contains(event.target as Node)) menu.open = false;
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") menu.open = false;
  });

  if ("serviceWorker" in navigator && import.meta.env.PROD) void navigator.serviceWorker.register("/sw.js").catch(() => {});
}
