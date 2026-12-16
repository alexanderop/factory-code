const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

const fullDay = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });

const precise = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "long",
  timeStyle: "medium",
});

export function messageTime(time: number, now: number) {
  const date = new Date(time);
  const today = new Date(now);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  const label =
    date.toDateString() === today.toDateString()
      ? ""
      : date.toDateString() === yesterday.toDateString()
        ? "Yesterday"
        : date.getFullYear() === today.getFullYear()
          ? day.format(date)
          : fullDay.format(date);

  return {
    text: (label ? label + " · " : "") + clock.format(date),
    title: precise.format(date),
    datetime: date.toISOString(),
  };
}
