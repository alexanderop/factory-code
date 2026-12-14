import type { InputContext } from "../../../shared/usage.ts";
import type { Run } from "../../../shared/contracts.ts";
import {
  currentPreview,
  type ReplyPreview,
  type Preview,
} from "../../../shared/streaming.ts";
import { append, entry } from "./events.ts";

type Send = (frame: ReplyPreview) => void;

export function replyStreams(delay = 80) {
  const latest = new Map<string, ReplyPreview>();
  const listeners = new Set<Send>();

  return {
    current: (id: string) => latest.get(id),
    relay(run: Run, frame: ReplyPreview | null | undefined) {
      const last = latest.get(run.id);

      if (
        !frame ||
        (!frame.text && !frame.context) ||
        !currentPreview(run, frame)
      ) {
        if (last) {
          latest.delete(run.id);

          for (const send of listeners)
            send({
              id: last.id,
              index: last.index,
              commentary: false,
              text: "",
            });
        }

        return;
      }

      if (
        last?.index === frame.index &&
        last.text === frame.text &&
        last.commentary === frame.commentary &&
        last.context?.input === frame.context?.input &&
        last.context?.model === frame.context?.model &&
        last.context?.contextWindow === frame.context?.contextWindow
      )
        return;
      latest.set(run.id, frame);

      for (const send of listeners) send(frame);
    },
    subscribe(send: Send) {
      listeners.add(send);

      for (const frame of latest.values())
        if (frame.text || frame.context) send(frame);

      return () => listeners.delete(send);
    },
    interrupted(run: Run) {
      const frame = latest.get(run.id);

      if (!frame?.text.trim() || !currentPreview(run, frame)) return run;

      return append(run, {
        ...entry(run.stage, "log", frame.text),
        interrupted: true,
        intermediate: frame.commentary,
      });
    },
    open(id: string, index: number) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let frame: ReplyPreview = { id, index, text: "", commentary: false };
      latest.set(id, frame);

      function flush() {
        timer = undefined;

        if (latest.get(id) === frame) for (const send of listeners) send(frame);
      }

      return {
        measure(context: InputContext) {
          if (latest.get(id) !== frame) return;
          frame = { ...frame, context };
          latest.set(id, frame);
          timer ??= setTimeout(flush, delay);
        },
        publish(preview: Preview) {
          if (latest.get(id) !== frame) return;
          frame = { ...frame, ...preview };
          latest.set(id, frame);

          if (!frame.text) {
            clearTimeout(timer);
            flush();
          } else timer ??= setTimeout(flush, delay);
        },
        close() {
          clearTimeout(timer);

          if (latest.get(id) === frame) latest.delete(id);
        },
      };
    },
  };
}
