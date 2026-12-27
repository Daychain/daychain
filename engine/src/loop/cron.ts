// Five-field cron in a named time zone.

import type { Millis } from "../contract"

const MINUTE = 60_000, HOUR = 60 * MINUTE
/** Long enough to reach the next 29 February across a century year. */
const HORIZON = 9 * 366 * 24 * HOUR

const FIELDS = [["minute", 0, 59], ["hour", 0, 23], ["day of the month", 1, 31], ["month", 1, 12], ["day of the week", 0, 7]] as const

type Cron = { minutes: Set<number>; hours: Set<number>; days: Set<number>; months: Set<number>; weekdays: Set<number>; anyDay: boolean; anyWeekday: boolean; anyHour: boolean }

function parse(expression: string): Cron | string {
  const parts = expression.trim().split(/\s+/)
  if (parts.length !== 5) return "A schedule has five parts: minute, hour, day of the month, month, day of the week."
  const sets: Set<number>[] = []
  for (const [index, [name, min, max]] of FIELDS.entries()) {
    const set = new Set<number>()
    for (const piece of (parts[index] ?? "").split(",")) {
      const match = piece.match(/^(?:(\*)|(\d{1,2})(?:-(\d{1,2}))?)(?:\/(\d{1,2}))?$/)
      const from = match?.[1] ? min : Number(match?.[2]), step = Number(match?.[4] ?? 1)
      const to = match?.[1] ? max : match?.[3] !== undefined ? Number(match[3]) : match?.[4] !== undefined ? max : from
      if (!match || from < min || to > max || from > to || step < 1) return `"${piece}" is not a ${name}; use ${min} to ${max}, for example "*", "5", "1-5" or "*/10".`
      for (let value = from; value <= to; value += step) set.add(index === 4 ? value % 7 : value)
    }
    sets.push(set)
  }
  const [minutes, hours, days, months, weekdays] = sets as [Set<number>, Set<number>, Set<number>, Set<number>, Set<number>]
  return { minutes, hours, days, months, weekdays, anyDay: !!parts[2]?.startsWith("*"), anyWeekday: !!parts[4]?.startsWith("*"), anyHour: !!parts[1]?.startsWith("*") }
}

/** Why a schedule cannot be used, or null. */
export function cronFault(expression: string, zone: string): string | null {
  const cron = parse(expression)
  if (typeof cron === "string") return cron
  try { new Intl.DateTimeFormat("en", { timeZone: zone }) } catch { return `"${zone}" is not a known time zone.` }
  return nextTime(expression, zone, 0) === null ? "This schedule never happens." : null
}

/**
 * The first matching minute after `after`, or null when there is none. When
 * clocks go back, a fixed hour runs once. When they go forward, a time that
 * does not exist that day is skipped.
 */
export function nextTime(expression: string, zone: string, after: Millis): Millis | null {
  const cron = parse(expression)
  if (typeof cron === "string") throw new Error(cron)
  const format = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
  const local = (at: Millis) => {
    const part = Object.fromEntries(format.formatToParts(at).map(p => [p.type, Number(p.value)])) as Record<"year" | "month" | "day" | "hour" | "minute", number>
    return { ...part, weekday: new Date(Date.UTC(part.year, part.month - 1, part.day)).getUTCDay() }
  }
  const end = after + HORIZON
  let at = Math.floor(after / MINUTE) * MINUTE + MINUTE
  while (at <= end) {
    const t = local(at)
    // As in every cron: when both day fields are given, either one is enough.
    const day = cron.anyDay || cron.anyWeekday ? cron.days.has(t.day) && cron.weekdays.has(t.weekday) : cron.days.has(t.day) || cron.weekdays.has(t.weekday)
    const toNextHour = (60 - t.minute) * MINUTE
    // Stops an hour short of midnight, because a day can have 23 or 25 hours.
    if (!day || !cron.months.has(t.month)) { at += toNextHour + Math.max(0, 22 - t.hour) * HOUR; continue }
    if (!cron.hours.has(t.hour)) { at += toNextHour; continue }
    if (!cron.minutes.has(t.minute)) { at += MINUTE; continue }
    const earlier = local(at - HOUR)
    if (!cron.anyHour && earlier.hour === t.hour && earlier.day === t.day) { at += toNextHour; continue }
    return at
  }
  return null
}
