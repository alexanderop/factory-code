// The same small scene-export example used to capture the development build.
// Both functions run here in the browser. No project, agent or backend is involved.
(() => {
  const panel = document.getElementById("review");
  const clip = panel.querySelector("video");
  const play = panel.querySelector("#play-clip");
  const caption = panel.querySelector("#clip-caption");
  const description = panel.querySelector(".comparison");
  const approve = panel.querySelector("#approve");
  const note = panel.querySelector("#note");
  const pending = panel.querySelector("#pending");
  const verdict = panel.querySelector("#verdict");
  const question = panel.querySelector("#question");
  const controls = panel.querySelectorAll("[data-export]");
  const scene = { picture: clip.getAttribute("src"), caption: "The Moon passes in front of the Sun." };
  const exports = {
    before: (source) => ({ picture: source.picture }),
    after: (source) => ({ picture: source.picture, caption: source.caption }),
  };
  let selected;

  function compare(choice) {
    selected = choice;
    const output = exports[choice](scene);
    for (const control of controls) control.setAttribute("aria-pressed", String(control.dataset.export === choice));
    caption.hidden = !output.caption;
    caption.textContent = output.caption || "";
    description.textContent = output.caption
      ? "After the fix, the export includes the original caption."
      : "Before the fix, the caption disappears on export.";
    approve.textContent = choice === "before" ? "View the fix →" : "Approve & run checks";
  }

  function decide(accepted) {
    const results = panel.querySelector("#result");
    results.replaceChildren();
    if (accepted) {
      const exportScene = exports[selected];
      const tests = [
        ["Picture preserved", exportScene(scene).picture === scene.picture],
        ["Caption matches the original", exportScene(scene).caption === scene.caption],
        ["Scenes without captions stay unchanged", exportScene({ picture: scene.picture }).caption === undefined],
      ];
      for (const [name, passed] of tests) {
        const row = document.createElement("div");
        row.textContent = (passed ? "✓ " : "✕ ") + name;
        results.append(row);
      }
      const passed = tests.filter(([, ok]) => ok).length;
      question.textContent = passed === tests.length ? "Approved. All 3 checks passed." : "Check failed. Review the export again.";
      panel.dataset.outcome = passed === tests.length ? "passed" : "stopped";
    } else {
      question.textContent = "Changes requested.";
      panel.dataset.outcome = "stopped";
      results.textContent = "You stopped this sample run at review. Verification didn’t run.";
    }
    const saved = panel.querySelector("#decision-note");
    saved.textContent = note.value.trim();
    saved.hidden = !saved.textContent;
    pending.hidden = true;
    verdict.hidden = false;
    clip.pause();
    question.focus();
  }

  function reset() {
    pending.hidden = false;
    verdict.hidden = true;
    delete panel.dataset.outcome;
    note.value = "";
    panel.querySelector("#decision-note").textContent = "";
    question.textContent = "Do the exported captions look right?";
    compare("before");
  }

  question.tabIndex = -1;
  for (const button of controls) button.addEventListener("click", () => compare(button.dataset.export));
  play.addEventListener("click", () => {
    if (clip.paused) clip.play().catch(() => { play.textContent = "Retry clip"; });
    else clip.pause();
  });
  clip.addEventListener("play", () => { play.textContent = "Pause clip"; });
  clip.addEventListener("pause", () => { play.textContent = "Play clip"; });
  approve.addEventListener("click", () => {
    if (selected === "after") decide(true);
    else compare("after");
  });
  panel.querySelector("#reject").addEventListener("click", () => decide(false));
  panel.querySelector("#again").addEventListener("click", () => {
    reset();
    controls[0].focus();
  });
  panel.querySelector(".movie-bar button").addEventListener("click", () => panel.close());
  panel.addEventListener("click", (event) => {
    if (event.target === panel) panel.close();
  });
  panel.addEventListener("close", () => {
    clip.pause();
    reset();
    if (location.hash === "#try") history.replaceState(null, "", location.pathname + location.search);
  });

  function navigate() {
    const hash = location.hash;
    if (hash !== "#try" && panel.open) panel.close();
    if (hash !== "#watch" && hash !== "#explainer" && dialog.open) dialog.close();
    if (hash === "#try" && !panel.open) {
      reset();
      panel.showModal();
      panel.scrollTop = 0;
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) clip.play().catch(() => {});
    } else if (hash === "#watch" || hash === "#explainer") {
      playFilm(hash === "#watch" ? "proof" : "explainer");
    }
    if (hash === "#install") document.getElementById("install").scrollIntoView();
  }
  window.addEventListener("hashchange", navigate);
  navigate();
})();
