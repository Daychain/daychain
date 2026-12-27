// Hours of the day in the factory's own time zone. Quiet hours may go over midnight: from 22:00 to 07:00.

import type { Millis } from "../protocol"

export const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/

/** The time of day in this zone, as "hh:mm". A zone that nobody knows counts as UTC. */
export function hourIn(zone: string, at: Millis): string {
  const read = (timeZone: string) => new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at)
  try {
    return read(zone)
  } catch {
    return read("UTC")
  }
}

/** Both ends the same: never quiet. */
export function isQuiet(quiet: { from: string; to: string } | null, zone: string, at: Millis): boolean {
  if (!quiet || quiet.from === quiet.to) return false
  const now = hourIn(zone, at)
  return quiet.from < quiet.to ? now >= quiet.from && now < quiet.to : now >= quiet.from || now < quiet.to
}
