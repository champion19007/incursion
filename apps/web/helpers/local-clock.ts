/** The hour and date in a time zone, or in this computer's when that zone is unknown. */
export function getLocalClockParts(now: Date, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  let zone = timeZone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(now);
  } catch {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(now)
  );
  return {
    timeZone: zone,
    date: new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long", month: "short", day: "numeric" }).format(
      now
    ),
    time: new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).format(now),
    greeting: hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening",
  };
}
