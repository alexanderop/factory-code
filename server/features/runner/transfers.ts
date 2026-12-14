import type { Attachment, RunnerTransfers } from "../../../shared/uploads.ts";

type Status = RunnerTransfers[number];

// Cancellation owns the file phase only. Once the final receipt has been
// accepted there is no cancel token for the subsequent provider request.
export function runnerTransfers() {
  const active = new Map<
    string,
    { status: Status; controller: AbortController }
  >();

  const listeners = new Set<(items: RunnerTransfers) => void>();
  const snapshot = () => Array.from(active.values(), (job) => job.status);

  function publish() {
    const items = snapshot();

    for (const notify of listeners) notify(items);
  }

  function begin(destination: string, count: number) {
    const token = crypto.randomUUID();
    const controller = new AbortController();
    const { signal } = controller;

    function start(file: Attachment, index: number) {
      signal.throwIfAborted();

      const status = {
        token,
        destination,
        name: file.name,
        index,
        count,
        bytes: 0,
        size: file.size,
      };

      active.set(token, { controller, status });
      publish();
      let previous = 0;

      return (bytes: number) => {
        const job = active.get(token);

        if (!job || job.status.index !== index || signal.aborted) return;
        const now = Date.now();

        if (now - previous < 120 && bytes !== file.size) return;
        previous = now;
        job.status = { ...status, bytes };
        publish();
      };
    }

    return {
      signal,
      start,
      close: () => {
        if (active.delete(token)) publish();
      },
    };
  }

  function cancel(token: string) {
    const job = active.get(token);

    if (!job) return false;
    job.controller.abort();

    return true;
  }

  function subscribe(notify: (items: RunnerTransfers) => void) {
    listeners.add(notify);
    notify(snapshot());

    return () => listeners.delete(notify);
  }

  return { begin, subscribe, cancel };
}

export type Transfers = ReturnType<typeof runnerTransfers>;
