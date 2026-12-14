const dialog = document.getElementById("film");
const video = dialog.querySelector("video");
const version = document.getElementById("version");
const movie = document.querySelector(".movie");

const films = {
  proof: ["lifecycle", "lifecycle-portrait", "lifecycle", "Define it once"],
  explainer: ["explainer", "explainer-portrait", "explainer", "How a software factory works"],
  trailer: ["factory-code", "portrait", "demo", "Factory Code trailer"],
};

const chapterMenus = {
  proof: document.getElementById("chapters"),
  explainer: document.getElementById("long-chapters"),
};

let current = "proof";

function playFilm(id) {
  current = id;
  const [wide, mobile, captions, title] = films[id];
  const portrait = window.matchMedia("(max-width: 700px) and (orientation: portrait)").matches;
  dialog.classList.toggle("portrait", portrait);
  const name = portrait ? mobile : wide;
  const path = "assets/" + name + ".mp4";

  if (video.getAttribute("src") !== path) {
    const track = video.querySelector("track");
    const captionsOn = track.track.mode === "showing";
    video.poster = "assets/" + (name === "factory-code" ? "share" : name) + ".jpg";
    track.src = "assets/" + captions + ".vtt";
    video.src = path;

    if (captionsOn) track.track.mode = "showing";
  }

  video.setAttribute("aria-label", title);
  version.textContent = id === "proof" ? "Sketchcast example · 2:50" : "Define it once · 1:44";
  version.href = id === "proof" ? "assets/explainer.mp4" : movie.href;

  for (const key of Object.keys(films)) {
    if (chapterMenus[key]) chapterMenus[key].hidden = id !== key;
    document.getElementById(key + "-notes").hidden = id !== key;
  }

  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  video.play().catch(() => {});
}

for (const link of [movie, version, document.getElementById("trailer")]) {
  link.addEventListener("click", (event) => {
    if (!dialog.showModal || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    playFilm(link.id === "trailer" ? "trailer" : link === version && current === "proof" ? "explainer" : "proof");

    if (link.id === "trailer") version.focus();
  });
}

for (const menu of Object.values(chapterMenus)) {
  menu.addEventListener("change", () => {
    video.currentTime = Number(menu.value);
    video.play().catch(() => {});
  });
}

video.addEventListener("timeupdate", () => {
  const menu = chapterMenus[current];

  if (!menu || document.activeElement === menu) return;

  for (const option of Array.from(menu.options).reverse()) {
    if (Number(option.value) <= video.currentTime) {
      menu.value = option.value;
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

  if (["#watch", "#explainer"].includes(location.hash)) history.replaceState(null, "", location.pathname + location.search);
});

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
