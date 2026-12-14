import { Schema as S } from "effect";
import { replyLimit, type Preview } from "../../../shared/streaming.ts";

const block = S.Struct({ type: S.String, text: S.optionalKey(S.String) });

const valid = S.is(
  S.Struct({
    type: S.String,
    index: S.optionalKey(S.Int),
    content_block: S.optionalKey(block),
    delta: S.optionalKey(block),
  }),
);

// Only forward top-level text blocks. Tool arguments, thinking and child
// conversations can be interleaved with these events.
export function claudeStream(send: (preview: Preview) => void) {
  let index: number | undefined;
  let text = "";

  function clear() {
    index = undefined;

    if (text) send({ text: "", commentary: false });
    text = "";
  }

  function add(value: string) {
    if (!value) return;
    text = (text + value).slice(-replyLimit);
    send({ text, commentary: false });
  }

  return {
    clear,
    observe(event: S.Json | undefined) {
      if (!valid(event)) return;

      switch (event.type) {
        case "message_start":
          clear();
          break;
        case "content_block_start":
          index = undefined;

          if (
            event.content_block?.type === "text" &&
            event.index !== undefined
          ) {
            index = event.index;
            add((text ? "\n\n" : "") + (event.content_block.text ?? ""));
          }

          break;
        case "content_block_delta":
          if (
            index !== undefined &&
            event.index === index &&
            event.delta?.type === "text_delta"
          )
            add(event.delta.text ?? "");
          break;
        case "content_block_stop":
          if (event.index === index) index = undefined;
          break;
        case "message_stop":
          index = undefined;
          break;
      }
    },
  };
}
