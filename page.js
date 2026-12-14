const dialog = document.querySelector("dialog");
const video = dialog.querySelector("video");

document.querySelector(".movie").addEventListener("click", (event) => {
  if (!dialog.showModal || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  const portrait = window.matchMedia("(max-width: 700px) and (orientation: portrait)").matches;
  if (dialog.classList.contains("portrait") !== portrait) {
    dialog.classList.toggle("portrait", portrait);
    video.poster = portrait ? "assets/portrait.jpg" : "assets/share.jpg";
    video.src = portrait ? "assets/portrait.mp4" : event.currentTarget.href;
  }
  dialog.showModal();
  // Native controls stay available if the browser blocks playback.
  video.play().catch(() => {});
});
dialog.querySelector("button").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});
dialog.addEventListener("close", () => video.pause());

function switchChoice(button, key) {
  for (const option of button.parentElement.children) {
    option.setAttribute("aria-pressed", String(option === button));
    document.getElementById(option.dataset[key]).hidden = option !== button;
  }
}

const descriptions = {
  gate: "The checkout repair workflow pauses at Review for permission to run tests.",
  answer: "Codex adds a play and pause shortcut in a separate worktree.",
  patch: "The diff shows the corrected quantity calculation and three new tests.",
};
const shot = document.querySelector(".shot");
const image = shot.querySelector("img");
for (const button of document.querySelectorAll("[data-view]")) {
  button.addEventListener("click", () => {
    switchChoice(button, "view");
    const view = button.dataset.view;
    image.alt = descriptions[view];
    image.src = "assets/" + view + ".webp";
    shot.href = image.src;
    document.getElementById("zoom").href = image.src;
  });
}

const copy = document.getElementById("copy");
const label = copy.querySelector("span");
const commands = document.getElementById("commands");
let timer;
for (const button of document.querySelectorAll("[data-mode]")) {
  button.addEventListener("click", () => {
    switchChoice(button, "mode");
    document.getElementById("launch").textContent = "pnpm " + button.dataset.mode;
    label.textContent = "Copy";
  });
}
copy.addEventListener("click", async () => {
  clearTimeout(timer);
  try {
    await navigator.clipboard.writeText(commands.textContent);
    label.textContent = "Copied";
  } catch {
    window.getSelection().selectAllChildren(commands);
    label.textContent = "Selected";
  }
  timer = setTimeout(() => { label.textContent = "Copy"; }, 2400);
});
