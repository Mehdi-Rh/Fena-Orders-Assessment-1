// T39h, design 06: "Today, 14:42", "Yesterday", "2 Dec". London time, like "Pay before" (A06).
// "Today" is worked out from the SERVER time (serverNow), not the browser clock.
const ZONE = "Europe/London";

function londonDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(date); // 2026-12-07
}

function dayBefore(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

// withTime: design 07 shows a time on every date ("1 Dec, 10:14"); design 06 only on today's.
export function createdText(createdIso: string, serverNowIso: string, withTime = false): string {
  const created = new Date(createdIso);
  const today = londonDay(new Date(serverNowIso));
  const day = londonDay(created);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(created);
  if (day === today) return `Today, ${time}`;
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  const date =
    day === dayBefore(today)
      ? "Yesterday"
      : new Intl.DateTimeFormat("en-GB", {
          timeZone: ZONE,
          day: "numeric",
          month: "short",
          ...(sameYear ? {} : { year: "numeric" }),
        }).format(created);
  return withTime ? `${date}, ${time}` : date;
}
