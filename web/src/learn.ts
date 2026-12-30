/** The 30-second tour and the spot-the-danger quiz. */
import { $ } from "./dom.ts";

const TOUR = [
  { target: "#address", text: "Start with any account address. Looking needs no wallet." },
  { target: "#example", text: "No address handy? This opens an example with real findings on testnet." },
  { target: "#practice", text: "Want to press Revoke yourself? This makes a test wallet in your browser." },
  { target: ".top a[href='#inspect']", text: "Before you sign something, paste it here and read what it gives away." },
];

const QUIZ = [
  { ask: "Which approval is more dangerous?", answers: ["5 USDC to an app's contract", "Unlimited USDC to an app's contract"], right: 1, why: "With no limit, the app can take everything you hold, and anything you add later." },
  { ask: "A site says \"claim your free reward\". What should you check?", answers: ["What the transaction would let it do", "That the button looks official"], right: 0, why: "A harmless looking claim can carry an approval inside it." },
  { ask: "An unknown key can sign for your account on its own. That is…", answers: ["Normal for new accounts", "A way to empty the account"], right: 1, why: "A key with enough weight can pay anyone without you." },
];

function setUpTour() {
  const box = $("tour");
  let step = 0;
  const clear = () => document.querySelector(".spot")?.classList.remove("spot");
  const show = () => {
    clear();
    const current = TOUR[step];
    if (!current) {
      box.hidden = true;
      return;
    }
    const target = document.querySelector<HTMLElement>(current.target);
    target?.classList.add("spot");
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
    $("tour-text").textContent = current.text;
    $("tour-next").textContent = step === TOUR.length - 1 ? "Done" : "Next";
    box.hidden = false;
  };
  $("tour-start").addEventListener("click", () => {
    location.hash = "check";
    step = 0;
    // Wait for the checker to be on screen.
    setTimeout(show, 50);
  });
  $("tour-next").addEventListener("click", () => {
    step++;
    show();
  });
  $("tour-close").addEventListener("click", () => {
    step = TOUR.length;
    show();
  });
}

function setUpQuiz() {
  let index = 0;
  let correct = 0;
  const answers = $("quiz-answers");
  const note = $("quiz-note");
  const next = $<HTMLButtonElement>("quiz-next");
  const show = () => {
    const q = QUIZ[index]!;
    $("quiz-ask").textContent = q.ask;
    note.textContent = "";
    next.hidden = true;
    answers.replaceChildren(
      ...q.answers.map((text, i) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = text;
        button.addEventListener("click", () => {
          const right = i === q.right;
          if (right) correct++;
          for (const [n, other] of [...answers.querySelectorAll("button")].entries()) {
            other.disabled = true;
            other.classList.add(n === q.right ? "right" : "wrong");
          }
          note.textContent = `${right ? "Yes." : "Not quite."} ${q.why}`;
          if (index === QUIZ.length - 1) note.textContent += ` You got ${correct} of ${QUIZ.length}.`;
          next.textContent = index === QUIZ.length - 1 ? "Play again" : "Next question";
          next.hidden = false;
        });
        return button;
      }),
    );
  };
  next.addEventListener("click", () => {
    index = (index + 1) % QUIZ.length;
    if (index === 0) correct = 0;
    show();
  });
  show();
}

export function setUpLearn() {
  setUpTour();
  setUpQuiz();
}
