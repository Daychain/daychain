// Moments and hours as people say them, and as the catalogue wants them: milliseconds, "08:00", and five fields for a schedule.

const HOUR = 3_600_000
export const DAY = 24 * HOUR
export type Preset = { name: string; at: (now: number) => number }

const morning = (now: number, days: number): number => new Date(new Date(now).setHours(9, 0, 0, 0) + days * DAY).setHours(9, 0, 0, 0)
const day = (now: number, days: number): number => new Date(now + days * DAY).setHours(0, 0, 0, 0)
const monday = (now: number): number => morning(now, ((8 - new Date(now).getDay()) % 7) || 7)

const SOON: readonly Preset[] = [{ name: "In an hour", at: (now) => now + HOUR }, { name: "Tomorrow morning", at: (now) => morning(now, 1) }, { name: "Next Monday", at: monday }, { name: "In a week", at: (now) => morning(now, 7) }]
const LONG: readonly Preset[] = [{ name: "In a week", at: (now) => day(now, 7) }, { name: "In 30 days", at: (now) => day(now, 30) }, { name: "In 90 days", at: (now) => day(now, 90) }, { name: "In a year", at: (now) => day(now, 365) }]
const BACK: readonly Preset[] = [{ name: "Today", at: (now) => day(now, 0) }, { name: "Yesterday", at: (now) => day(now, -1) }, { name: "7 days ago", at: (now) => day(now, -7) }, { name: "30 days ago", at: (now) => day(now, -30) }]

/** What is offered first for a moment. A right that ends is given for longer than a question is put aside. */
export function presetsFor(field: string, ahead: boolean): readonly Preset[] {
  if (!ahead) return field === "to" ? [{ name: "Now", at: (now) => now }, ...BACK.slice(0, 2)] : BACK
  // Going live by itself is allowed for 90 days at most.
  return field === "ends" ? LONG : field === "liveUntil" ? LONG.slice(0, 3) : SOON
}

const two = (part: number): string => String(part).padStart(2, "0")
/** A moment as a field for a date and a time takes it, in the time of this computer. */
export function toField(at: number): string {
  const on = new Date(at)
  return `${on.getFullYear()}-${two(on.getMonth() + 1)}-${two(on.getDate())}T${two(on.getHours())}:${two(on.getMinutes())}`
}
export function fromField(text: string): number | undefined {
  const at = new Date(text).getTime()
  return Number.isFinite(at) ? at : undefined
}

// ── A schedule ───────────────────────────────────────────────────────────────

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const
export type Often = "hour" | "day" | "work" | "week" | "own"
export type Schedule = { often: Often; time: string; /** 1 is Monday. */ day: number; line: string }

/** Reads a line of five fields. What it cannot say in words stays the line it was. */
export function readCron(line: string): Schedule {
  const [minute = "", hour = "", date, month, week] = line.trim().split(/\s+/)
  const plain = date === "*" && month === "*" && /^\d{1,2}$/.test(minute)
  if (plain && hour === "*" && week === "*") return { often: "hour", time: `00:${two(Number(minute))}`, day: 1, line }
  if (plain && /^\d{1,2}$/.test(hour)) {
    const time = `${two(Number(hour))}:${two(Number(minute))}`
    if (week === "*") return { often: "day", time, day: 1, line }
    if (week === "1-5") return { often: "work", time, day: 1, line }
    if (/^[0-7]$/.test(week ?? "")) return { often: "week", time, day: Number(week) || 7, line }
  }
  return { often: "own", time: "08:00", day: 1, line }
}
export function writeCron({ often, time, day: on, line }: Schedule): string {
  const [hour = 8, minute = 0] = time.split(":").map(Number)
  if (often === "own") return line
  if (often === "hour") return `${minute} * * * *`
  return `${minute} ${hour} * * ${often === "day" ? "*" : often === "work" ? "1-5" : on % 7}`
}
