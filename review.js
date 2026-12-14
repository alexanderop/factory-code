// The two approval paths are compiled from the filmed YAML and its ungated variant.
// This is a fixed browser exercise. It never evaluates user-provided code.
(() => {
  const panel = document.getElementById("review");
  const el = (id) => document.getElementById(id);
  const variants = JSON.parse(el("sample-paths").textContent);
  const choices = [...panel.querySelectorAll("[data-task]")];
  const approval = el("approval");
  const run = el("run");
  const stop = el("stop");

  const tasks = [
    {
      title: "Three items, one charge",
      before: "Three $24 items cost just $24. The total ignores quantity.",
      change: "Multiply price by quantity. Add tests for one item, three items and an empty cart.",
      summary: "3 × $24 = $72",
      total: (price, quantity) => price * quantity,
    },
    {
      title: "A new checkout option",
      before: "Offer gift wrap for $5 per order. Keep the existing checkout tests.",
      change: "Add $5 once per wrapped order. Check the fee for both single and multiple items.",
      summary: "$24 + $5 = $29",
      total: (price, quantity, wrapped = false) => price * quantity + (wrapped ? 5 : 0),
    },
  ];

  let spec, active, index, state, timer;
  const passed = new Set();

  function status(title, text, action, next) {
    state = next;
    el("question").textContent = title;
    el("result").textContent = text;
    run.textContent = action;
    run.disabled = next === "running";
    const busy = next === "waiting" || next === "running";
    stop.hidden = !busy;
    approval.disabled = busy;

    for (const [i, button] of choices.entries()) {
      button.disabled = busy;
      button.dataset.passed = String(passed.has(i));
      button.setAttribute("aria-pressed", String(active === i));
    }

    el("install-link").hidden = passed.size !== 2;
    panel.dataset.state = next;

    const steps = spec.path.map((stage, i) => {
      const row = document.createElement("span");
      row.textContent = stage.id;
      row.title = stage.worker;
      row.dataset.done = String(i < index);

      if (i === index) row.setAttribute("aria-current", "step");

      return row;
    });

    panel.querySelector(".statusline").replaceChildren(...steps);
  }

  function select(i) {
    active = i;
    index = -1;
    status(tasks[i].title, tasks[i].before, i ? "Run feature →" : "Run bug fix →", "ready");
  }

  function reset() {
    clearTimeout(timer);
    passed.clear();
    spec = variants[approval.checked ? 0 : 1];
    el("revision").textContent = spec.revision;
    el("snippet").textContent = spec.excerpt;
    el("rule").textContent = approval.checked
      ? "Both requests wait for you at Review."
      : "Both requests go straight from review to testing.";
    select(0);
  }

  function verify() {
    const { total, summary } = tasks[active];
    const checks = [total(24, 3) === 72, total(24, 1) === 24, total(24, 0) === 0];

    if (active) checks.push(total(24, 1, true) === 29, total(24, 3, true) === 77);

    if (!checks.every(Boolean)) {
      status("Check failed", "Review the checkout change.", "Retry", "stopped");

      return;
    }

    index++;
    passed.add(active);
    const complete = passed.size === 2;
    status(summary + " · " + checks.length + " tests passed",
      complete ? "Both requests used factory.yaml " + spec.revision + ". Change the approval rule to try again."
        : "Run the second request with the same factory.yaml " + spec.revision + ".",
      complete ? "Start over" : active ? "Run bug fix →" : "Run feature →",
      complete ? "done" : "next");
  }

  function advance() {
    const stage = spec.path[++index];
    const task = tasks[active];

    if (stage.approval) {
      status(stage.approval, task.change, "Approve & run tests", "waiting");

      return;
    }

    if (stage.id === "verify") return verify();
    const progress = {investigate: "Investigating…", implement: "Implementing…", review: "Reviewing…"};
    status(progress[stage.id],
      stage.id === "investigate" ? task.before : task.change, "Running…", "running");
    timer = setTimeout(advance, 680);
  }

  run.addEventListener("click", () => {
    if (state === "done") return reset();

    if (state === "next") select(1 - active);

    if (state === "stopped") select(active);
    advance();
  });
  stop.addEventListener("click", () => {
    clearTimeout(timer);
    status("Stopped before testing", "No checks ran for this request.", "Retry", "stopped");
    run.focus();
  });
  choices.forEach((choice, i) => choice.addEventListener("click", () => select(i)));
  approval.addEventListener("change", reset);
  panel.querySelector(".movie-bar button").addEventListener("click", () => panel.close());
  panel.addEventListener("click", (event) => {
    if (event.target === panel) panel.close();
  });
  panel.addEventListener("close", () => {
    reset();

    if (location.hash === "#try") history.replaceState(null, "", location.pathname + location.search);
  });

  function navigate() {
    const hash = location.hash;

    if (hash !== "#try" && panel.open) panel.close();

    if (hash !== "#watch" && hash !== "#explainer" && dialog.open) dialog.close();

    if (hash === "#try" && !panel.open) {
      approval.checked = true;
      reset();
      panel.showModal();
      panel.scrollTop = 0;
    } else if (hash === "#watch" || hash === "#explainer") {
      playFilm(hash === "#watch" ? "proof" : "explainer");
    }

    if (hash === "#install") document.getElementById("install").scrollIntoView();
  }

  window.addEventListener("hashchange", navigate);
  navigate();
})();
