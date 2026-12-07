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

export function createdText(createdIso: string, serverNowIso: string): string {
  const created = new Date(createdIso);
  const today = londonDay(new Date(serverNowIso));
  const day = londonDay(created);
  if (day === today) {
    const time = new Intl.DateTimeFormat("en-GB", {
      timeZone: ZONE,
      hour: "2-digit",
      minute: "2-digit",
    }).format(created);
    return `Today, ${time}`;
  }
  if (day === dayBefore(today)) return "Yesterday";
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONE,
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(created);
}
