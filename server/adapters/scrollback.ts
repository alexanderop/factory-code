// Retain complete trailing lines where possible. One chatty line can exhaust the
// byte budget on its own, so it is bounded independently of newline frequency.
export function scrollback(maxLines = 5000, maxBytes = 8 * 1024 * 1024) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  let newlines = 0;
  let terminated = false;

  function append(text: string) {
    if (!text) return;
    const data = Buffer.from(text);
    const last = chunks.at(-1);

    if (last && last.length + data.length <= 4096)
      chunks[chunks.length - 1] = Buffer.concat([last, data]);
    else chunks.push(data);
    terminated = text.endsWith("\n");
    bytes += data.length;

    for (const byte of data) if (byte === 10) newlines++;
    const limit = terminated ? maxLines : maxLines - 1;

    while (bytes > maxBytes || newlines > limit) {
      const head = chunks[0];
      let offset = 0;

      while (
        offset < head.length &&
        (bytes - offset > maxBytes || newlines > limit)
      ) {
        if (head[offset] === 10) newlines--;
        offset++;
      }

      while (offset < head.length && (head[offset] & 0xc0) === 0x80) offset++;
      bytes -= offset;

      if (offset === head.length) chunks.shift();
      else chunks[0] = head.subarray(offset);
    }
  }

  function read() {
    return Buffer.concat(chunks, bytes).toString();
  }

  function recent() {
    let result = "";

    for (let i = chunks.length - 1; i >= 0 && result.length < 16000; i--)
      result = chunks[i].toString() + result;

    return result.slice(-16000);
  }

  return { append, read, recent };
}
