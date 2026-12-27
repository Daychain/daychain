// Times as the people of a factory read them. A server mostly runs on UTC, so the zone is always said.

const format = (zone: string, locale: string, how: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
  try { return new Intl.DateTimeFormat(locale, { ...how, timeZone: zone }) } catch { return new Intl.DateTimeFormat(locale, { ...how, timeZone: "UTC" }) }
}

export function clockIn(zone: string): { /** "2027-01-15 09:00:00 CET", for lists. */ line(at: number): string; /** "15 January 2027 at 09:00 (Europe/Amsterdam)" */ words(at: number): string } {
  const seconds = format(zone, "sv-SE", { dateStyle: "short", timeStyle: "medium" }), short = format(zone, "en-GB", { timeZoneName: "short" }), long = format(zone, "en-GB", { dateStyle: "long", timeStyle: "short" })
  return {
    line: at => `${seconds.format(at)} ${short.formatToParts(at).find(({ type }) => type === "timeZoneName")?.value ?? ""}`.trim(),
    words: at => `${long.format(at)} (${long.resolvedOptions().timeZone})`,
  }
}
