export const explain = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);
