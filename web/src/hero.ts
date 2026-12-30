/** The home page artwork is a toy version of the product: click a dot to cut its access. */
import { $ } from "./dom.ts";

export function setUpHero() {
  const art = document.querySelector<SVGSVGElement>(".orbit");
  if (!art) return;
  const note = $("orbit-note");
  const reset = $<HTMLButtonElement>("orbit-reset");
  const dots = [...art.querySelectorAll<SVGCircleElement>(".sat")];
  const kind = (dot: SVGCircleElement) => dot.closest(".ring")!.classList[1] as "apps" | "keys" | "issuers";
  const NAMES = { apps: "an app approval", keys: "an extra key", issuers: "an issuer power" };

  const update = (message?: string) => {
    const left = dots.filter((d) => kind(d) !== "issuers" && !d.classList.contains("cut")).length;
    art.dataset.safe = String(left === 0);
    reset.hidden = !dots.some((d) => d.classList.contains("cut"));
    note.textContent =
      message ??
      (left
        ? `${left} ${left === 1 ? "thing" : "things"} you could remove can still reach this wallet. Click a dot.`
        : "All removable access is gone. Issuer powers stay with the asset.");
  };

  for (const dot of dots) {
    dot.setAttribute("tabindex", "0");
    dot.setAttribute("role", "button");
    dot.setAttribute("aria-label", `Cut off ${NAMES[kind(dot)]}`);
    // The direction straight away from the wallet, for the dot to fly off along.
    const dx = Number(dot.getAttribute("cx")) - 240;
    const dy = Number(dot.getAttribute("cy")) - 240;
    const length = Math.hypot(dx, dy);
    dot.style.setProperty("--dx", `${(dx / length) * 90}px`);
    dot.style.setProperty("--dy", `${(dy / length) * 90}px`);

    const cut = () => {
      if (kind(dot) === "issuers") {
        dot.classList.remove("stuck");
        void dot.getBoundingClientRect();
        dot.classList.add("stuck");
        update("Issuer powers come with the asset. To give one up, sell or return the asset.");
        return;
      }
      dot.classList.add("cut");
      dot.setAttribute("tabindex", "-1");
      update();
    };
    dot.addEventListener("click", cut);
    dot.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      cut();
    });
  }
  reset.addEventListener("click", () => {
    for (const dot of dots) {
      dot.classList.remove("cut", "stuck");
      dot.setAttribute("tabindex", "0");
    }
    update();
  });
  update();
}
