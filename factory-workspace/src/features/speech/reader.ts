import { Component, Mount } from "@effect/ui";
import { Effect } from "effect";
import { control } from "../../components/mountedButton.ts";
import { passages } from "./passages.ts";

let stopCurrent: (() => void) | undefined;
let voiceURI = "";
let rate = 1;
let follow = false;

function read(root: HTMLElement, panel: HTMLElement, selection?: Range) {
  stopCurrent?.();
  const speech = window.speechSynthesis;
  const lines = passages(root, selection);
  const words = new Intl.Segmenter(undefined, { granularity: "word" });
  const events = new AbortController();
  const progress = document.createElement("progress");
  progress.max = lines.length || 1;
  progress.setAttribute("aria-label", "Reading progress");
  const voice = document.createElement("select");
  voice.setAttribute("aria-label", "Reading voice");
  const speed = document.createElement("select");
  speed.setAttribute("aria-label", "Reading speed");

  for (const value of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2])
    speed.add(new Option(value + "×", String(value), false, value === rate));

  let index = 0;
  let active: SpeechSynthesisUtterance | undefined;
  let paused = false;

  function stop() {
    if (stopCurrent !== stop) return;
    stopCurrent = undefined;
    const cancel = !!active;
    active = undefined;
    events.abort();

    if (cancel) {
      speech.cancel();

      if (speech.paused) speech.resume();
    }

    CSS.highlights?.delete("reading");
    panel.replaceChildren();
  }

  function error(message: string) {
    active = undefined;
    panel.replaceChildren(message, control("Dismiss", stop));
    CSS.highlights?.delete("reading");
  }

  function mark(range: Range, scroll = false) {
    if (CSS.highlights) CSS.highlights.set("reading", new Highlight(range));

    if (scroll && follow)
      range.startContainer.parentElement?.scrollIntoView({ block: "nearest" });
  }

  function play() {
    if (active) {
      active = undefined;
      speech.cancel();
    }

    if (speech.paused) speech.resume();
    paused = false;
    pause.textContent = "Pause";
    const line = lines[index];

    if (!line || !root.isConnected) return stop();
    progress.value = index;
    const utterance = new SpeechSynthesisUtterance(line.text);
    active = utterance;
    utterance.rate = rate;
    utterance.voice =
      speech
        .getVoices()
        .find((v) => v.localService && v.voiceURI === voiceURI) ?? null;

    if (utterance.voice) utterance.lang = utterance.voice.lang;
    utterance.onstart = () => {
      if (active === utterance) mark(line.range(0, line.text.length), true);
    };

    const boundaries = words.segment(line.text);
    utterance.onboundary = (event) => {
      if (active !== utterance || event.name !== "word") return;
      const word = boundaries.containing(event.charIndex);

      if (!word?.isWordLike) return;
      mark(line.range(word.index, word.index + word.segment.length));
      progress.value = index + word.index / line.text.length;
    };

    utterance.onend = () => {
      if (active !== utterance) return;
      active = undefined;
      index++;
      play();
    };

    utterance.onerror = () => {
      if (active === utterance)
        error("Speech unavailable. Check your system voice.");
    };

    speech.speak(utterance);
  }

  const pause = control("Pause", () => {
    paused = !paused;

    if (paused) speech.pause();
    else speech.resume();
    pause.textContent = paused ? "Resume" : "Pause";
  });

  const scroll = control("Follow", () => {
    follow = !follow;
    const line = lines[index];

    if (follow && line)
      line
        .range(0, line.text.length)
        .startContainer.parentElement?.scrollIntoView({ block: "nearest" });
    scroll.setAttribute("aria-pressed", String(follow));
  });

  scroll.setAttribute("aria-pressed", String(follow));

  function voices() {
    voice.replaceChildren(new Option("System voice", ""));

    for (const v of speech.getVoices())
      if (v.localService)
        voice.add(
          new Option(
            v.name + " · " + v.lang,
            v.voiceURI,
            false,
            v.voiceURI === voiceURI,
          ),
        );
  }

  stopCurrent = stop;
  panel.setAttribute("role", "status");

  if (!lines.length) error("No readable text.");
  else if (!speech || !window.SpeechSynthesisUtterance)
    error("Read-aloud is unavailable on this device.");
  else {
    voices();
    speech.addEventListener("voiceschanged", voices, { signal: events.signal });
    voice.onchange = () => {
      voiceURI = voice.value;
      play();
    };

    speed.onchange = () => {
      rate = Number(speed.value);
      play();
    };

    panel.replaceChildren(
      pause,
      control("Stop", stop),
      progress,
      voice,
      speed,
      scroll,
    );
    play();
  }

  return stop;
}

export const readButton = Mount.make(
  "ReadAloud",
  {},
  (button: HTMLButtonElement) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let stop: (() => void) | undefined;
        button.onmousedown = (event) => event.preventDefault();
        button.onclick = () => {
          const article = button.closest("article");

          const root = article?.querySelector<HTMLElement>(
            ".md-message > .markdown",
          );

          const panel = article?.querySelector<HTMLElement>(".read-panel");

          if (!root || !panel) return;
          const selection = window.getSelection();

          const range =
            selection?.rangeCount &&
            !selection.isCollapsed &&
            root.contains(selection.getRangeAt(0).commonAncestorContainer)
              ? selection.getRangeAt(0)
              : undefined;

          stop = read(root, panel, range);
        };

        return () => {
          stop?.();
          button.onclick = null;
          button.onmousedown = null;
        };
      }),
      (dispose) => Effect.sync(dispose),
    ).pipe(Effect.as(Component.noop)),
);
