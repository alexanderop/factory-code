import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";

export const richText = [
  "~~~mermaid",
  "flowchart LR",
  "  A[Request] --> B[Review] --> C[Ship]",
  "~~~",
  "",
  "~~~mermaid",
  "invalid diagram",
  "~~~",
  "",
  "![Preview](./output.svg)",
  "",
  "![Animation](./loading.gif)",
  "",
  "![Narration](./speech.wav)",
  "",
  "![Movie](./clip.webm)",
  "",
  "![Outside](../escape.png)",
  "",
  "![Remote](https://media.invalid/image.gif)",
];

const gif = "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";

export function mediaFixtures(repo: string) {
  writeFileSync(
    join(repo, "output.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="60"><rect width="100%" height="100%" fill="teal"/><script>alert(1)</script></svg>',
  );
  writeFileSync(join(repo, "loading.gif"), Buffer.from(gif, "base64"));
  const wav = Buffer.alloc(844, 128);
  wav.write("RIFF");
  wav.writeUInt32LE(836, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(800, 40);
  writeFileSync(join(repo, "speech.wav"), wav);
  // A quarter second of solid blue VP8 video.
  writeFileSync(
    join(repo, "clip.webm"),
    Buffer.from(
      "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHNTbuMU6uEElTDZ1OsggEa7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmpyrXsYMPQkBNgI1MYXZmNjIuMTIuMTAyV0GNTGF2ZjYyLjEyLjEwMhZUrmvIrgEAAAAAAAA/14EBc8WIU/miY95Tn3ucgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QCYloA4JCwgSC6gSCagQJVsIRVuYEBElTDZ9hzc6BjwIBnyJpFo4dFTkNPREVSRIeNTGF2ZjYyLjEyLjEwMnNzsmPAi2PFiFP5omPeU597Z8ihRaOHRU5DT0RFUkSHlExhdmM2Mi4yOC4xMDIgbGlidnB4H0O2dUDM54EAo72BAACA0AIAnQEqIAAgAABHCIWFiIWEiAICAnWqA/gCCCEIPQD+/00S//xYV/FhX8WFf/FhX/z8zu3F/OYAo5WBACgAsQEABRCsABgAGFgv9AAIcACjlYEAUACxAQAFEKwAGAAYWC/0AAhwAKOVgQB4ALEBAAUQrAAYABhYL/QACHAAo5WBAKAAsQEABRCsABgAGFgv9AAIcACjlYEAyACxAQAFEKwAGAAYWC/0AAhwAKOVgQDwALEBAAUQrAAYABhYL/QACHAA",
      "base64",
    ),
  );
}

export async function richReplies(page: Page) {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const image = (name: string) => page.getByRole("img", { name, exact: true });
  const diagram = image("Mermaid diagram");
  await diagram.waitFor();
  await page.getByText("Could not render diagram. Showing source.").waitFor();
  await button("Source").click();
  await page.getByText("flowchart LR", { exact: false }).waitFor();
  await button("Diagram").click();
  await diagram.click();
  const dialog = page.getByRole("dialog", { name: "Mermaid diagram" });
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await dialog.getByRole("button", { name: "Close" }).click();

  for (const kind of ["SVG", "PNG"]) {
    const file = page.waitForEvent("download");
    await button("Download " + kind)
      .first()
      .click();
    assert.equal(
      (await file).suggestedFilename(),
      "diagram." + kind.toLowerCase(),
    );
  }

  await image("Preview").scrollIntoViewIfNeeded();
  await image("Animation").waitFor();
  await button("Pause animation").click();
  await button("Play animation").click();
  await page.getByText("Image · Outside").waitFor();
  assert.equal(
    await page.locator(".md-media video,.md-media audio").count(),
    0,
  );
  await button("Load audio · Narration").click();
  await button("Load video · Movie").click();
  await page.waitForFunction(() => {
    const players = document.querySelectorAll<HTMLMediaElement>(
      ".md-media audio,.md-media video",
    );

    return (
      players.length === 2 &&
      Array.from(players).every((el) => el.controls && el.readyState >= 1)
    );
  });
  const remote = page.waitForRequest("https://media.invalid/image.gif");
  await button("Load image from media.invalid · Remote").click();
  assert.equal((await remote).headers().referer, undefined);
  await page.evaluate(() => {
    const synth = window.speechSynthesis;
    synth.speak = (utterance) => {
      document.body.dataset.spoken = utterance.text;
      utterance.dispatchEvent(new Event("start"));
      window.addEventListener(
        "test-boundary",
        () =>
          utterance.dispatchEvent(
            new SpeechSynthesisEvent("boundary", {
              utterance,
              name: "word",
              charIndex: 5,
            }),
          ),
        { once: true },
      );
    };
  });

  const highlight = () =>
    page.evaluate(() =>
      Array.from(CSS.highlights.get("reading") ?? [])
        .map(String)
        .join(""),
    );

  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await button("Read aloud").click();
  assert.equal(await highlight(), "Ship today");
  await page.evaluate(() => window.dispatchEvent(new Event("test-boundary")));
  assert.equal(await highlight(), "today");
  await button("Pause").click();
  await button("Resume").click();
  await page.getByLabel("Reading speed").selectOption("1.5");
  await button("Stop").click();
  assert.equal(await highlight(), "");
  await page
    .getByRole("heading", { name: "Ship today" })
    .locator("strong")
    .evaluate((node) => {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(node);
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
  await button("Read aloud").click();
  assert.equal(
    await page.evaluate(() => document.body.dataset.spoken),
    "today",
  );
  await button("Show source").click();
  await page.waitForFunction(() => !CSS.highlights.has("reading"));
  await button("Show preview").click();
  await diagram.waitFor();
}
