const dialog = document.querySelector("dialog");
const video = dialog.querySelector("video");
const chapters = document.getElementById("chapters");
const version = document.getElementById("version");
const movie = document.querySelector(".movie");

function playFilm(short) {
  const portrait = window.matchMedia("(max-width: 700px) and (orientation: portrait)").matches;
  dialog.classList.toggle("portrait", portrait);
  const wide = short ? "factory-code" : "explainer";
  const mobile = short ? "portrait" : "explainer-portrait";
  const path = "assets/" + (portrait ? mobile : wide) + ".mp4";
  if (video.getAttribute("src") !== path) {
    const track = video.querySelector("track");
    const captionsOn = track.track.mode === "showing";
    video.poster = portrait
      ? (short ? "assets/portrait.jpg" : "assets/explainer-portrait.jpg")
      : (short ? "assets/share.jpg" : "assets/explainer.jpg");
    track.src = short ? "assets/demo.vtt" : "assets/explainer.vtt";
    video.src = path;
    if (captionsOn) track.track.mode = "showing";
  }
  video.setAttribute("aria-label", short ? "Factory Code trailer" : "How a software factory works");
  version.textContent = short ? "Full explainer · 2:50" : "Short trailer · 1:00";
  version.href = short ? movie.href : "assets/factory-code.mp4";
  chapters.hidden = short;
  document.getElementById("explainer-notes").hidden = short;
  document.getElementById("trailer-notes").hidden = !short;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  // Direct links may need a second click under the browser's autoplay policy.
  video.play().catch(() => {});
}

for (const link of [movie, version]) {
  link.addEventListener("click", (event) => {
    if (!dialog.showModal || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    playFilm(link === version && !chapters.hidden);
  });
}
chapters.addEventListener("change", () => {
  video.currentTime = Number(chapters.value);
  video.play().catch(() => {});
});
video.addEventListener("timeupdate", () => {
  if (chapters.hidden || document.activeElement === chapters) return;
  for (const option of Array.from(chapters.options).reverse()) {
    if (Number(option.value) <= video.currentTime) {
      chapters.value = option.value;
      break;
    }
  }
});
dialog.querySelector("button").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});
dialog.addEventListener("close", () => {
  video.pause();
  if (location.hash === "#watch") history.replaceState(null, "", location.pathname + location.search);
});
function openLinkedFilm() {
  if (location.hash === "#watch" && dialog.showModal) playFilm(false);
}
window.addEventListener("hashchange", openLinkedFilm);
openLinkedFilm();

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
