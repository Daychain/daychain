// When something begins by itself, in words: a time out of a line of five fields, or something that happens. And the other way
// round: what somebody said in a sentence, as such a time. What was understood is always shown back before anything is sent.

import { DAYS, readCron, writeCron } from "../every/moments"
import { clock, dayKey, dayLabel } from "../format"

type Trigger = { type: "schedule"; cron: string; zone: string } | { type: "event"; event: string }

export const HAPPENS: readonly { id: string; name: string; says: string }[] = [
  { id: "goal_done", name: "When a goal is done", says: "Every point of it is proven" },
  { id: "merged", name: "When a change goes into the project", says: "After each piece of work that was accepted" },
  { id: "signal", name: "When a report comes in", says: "From a person, a tester or another service" },
  { id: "parked", name: "When work gets stuck", says: "Somebody gave up on it for now" },
  { id: "idle", name: "When nobody has anything to do", says: "All work is done, or waits for you" },
]
const eventName = (id: string): string => HAPPENS.find((each) => each.id === id)?.name ?? "When something happens"

/** What the service has as the beginning of an automation. It can be from a newer one, so nothing about its form is taken for granted. */
export function triggerOf(value: unknown): Trigger | null {
  const it = (value ?? {}) as Partial<Record<"type" | "cron" | "zone" | "event", unknown>>
  if (it.type === "schedule" && typeof it.cron === "string") return { type: "schedule", cron: it.cron, zone: typeof it.zone === "string" ? it.zone : "" }
  if (it.type === "event" && typeof it.event === "string") return { type: "event", event: it.event }
  return null
}
export const wordsIn = (does: unknown): string => {
  const text = (does as { text?: unknown } | null)?.text
  return typeof text === "string" ? text : typeof does === "string" ? does : ""
}

export const zoneHere = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
const place = (zone: string): string => (zone.split("/").at(-1) ?? zone).replace(/_/g, " ")

/** A moment for the middle of a sentence: "today at 08:00", "yesterday", "on Tuesday, January 5". Of one that is ahead the time counts too. */
export function inside(at: number, now: number): string {
  const days = Math.round((dayKey(at) - dayKey(now)) / 86_400_000)
  if (days === 0) return `today at ${clock(at)}`
  if (days === 1) return `tomorrow at ${clock(at)}`
  if (days === -1) return "yesterday"
  return `on ${dayLabel(at, now)}`
}
/** An hour as this computer writes hours, like every other time on the page. */
const hourOf = (time: string): string => clock(new Date(2026, 0, 5, Number(time.slice(0, 2)), Number(time.slice(3))).getTime())

/** "Every morning at 08:00", "Every Friday at 08:00". */
function sayCron(cron: string): string {
  const { often, time: said, day } = readCron(cron)
  const time = hourOf(said)
  switch (often) {
    case "hour":
      return said.endsWith(":00") ? "Every hour" : `Every hour, at ${Number(said.slice(3))} past`
    case "day": {
      const hour = Number(said.slice(0, 2))
      return `Every ${hour >= 5 && hour < 12 ? "morning" : hour >= 17 && hour < 22 ? "evening" : hour >= 22 || hour < 5 ? "night" : "day"} at ${time}`
    }
    case "work":
      return `Every work day at ${time}`
    case "week":
      return `Every ${DAYS[day - 1]} at ${time}`
    case "own": {
      const [minute, hour, date, month, week] = cron.trim().split(/\s+/)
      if (/^\d+$/.test(minute ?? "") && /^\d+$/.test(hour ?? "") && /^\d+$/.test(date ?? "") && month === "*" && week === "*") return `Every month on day ${date} at ${hourOf(`${hour!.padStart(2, "0")}:${minute!.padStart(2, "0")}`)}`
      return "At times of its own"
    }
  }
}
export function sayTrigger(value: unknown, here = zoneHere()): string {
  const it = triggerOf(value)
  if (!it) return "At its own moment"
  if (it.type === "event") return eventName(it.event)
  return `${sayCron(it.cron)}${it.zone && it.zone !== here ? `, in the time of ${place(it.zone)}` : ""}`
}

// ── Out of a sentence ────────────────────────────────────────────────────────

export type Understood = { cron: string | null; event: string | null; /** What is left when the time is taken out: what to do. */ what: string }

const NUMBER: Record<string, string> = { midnight: "00:00", noon: "12:00", midday: "12:00" }
/** "at 8", "at 14:30", "at 8 pm", "at noon". */
const AT = /\s*\b(?:at|around|by)\s+(?:(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|o'?clock)?|(noon|midday|midnight))(?![\w:])/i
const DAY_NAMES = DAYS.map((day) => day.toLowerCase())
/** The usual ways to say how often. The first that fits counts. */
const OFTEN: readonly [sign: RegExp, cron: (day: number) => string][] = [
  [/\b(?:every|each) hour\b|\bhourly\b/i, () => "0 * * * *"],
  [/\b(?:every|each) (?:work ?day|weekday|working day)\b|\bon (?:work ?days|weekdays|working days)\b/i, () => "0 8 * * 1-5"],
  [new RegExp(`\\b(?:(?:every|each)|once a week on|on) (${DAY_NAMES.join("|")})s?\\b(?: (morning|afternoon|evening|night))?`, "i"), (day) => `0 8 * * ${day % 7}`],
  [/\b(?:every|each) (?:month)\b|\bmonthly\b|\bonce a month\b/i, () => "0 8 1 * *"],
  [/\b(?:every|each) week\b|\bweekly\b|\bonce a week\b/i, () => "0 8 * * 1"],
  [/\b(?:every|each) morning\b|\bin the mornings?\b/i, () => "0 8 * * *"],
  [/\b(?:every|each) afternoon\b/i, () => "0 14 * * *"],
  [/\b(?:every|each) evening\b/i, () => "0 18 * * *"],
  [/\b(?:every|each) night\b|\bnightly\b/i, () => "0 2 * * *"],
  [/\b(?:every|each) day\b|\bdaily\b|\bonce a day\b/i, () => "0 8 * * *"],
]
const PART_OF_DAY: Record<string, string> = { morning: "08:00", afternoon: "14:00", evening: "18:00", night: "22:00" }
const WHEN = "(?:when(?:ever)?|every time|each time|as soon as|after)"
const EVENT: readonly [sign: RegExp, event: string][] = [
  [new RegExp(`\\b${WHEN} (?:a|an|any|each|every|the) goal (?:is|gets|was) (?:done|finished|ready)\\b|\\bafter (?:each|every) goal\\b`, "i"), "goal_done"],
  [new RegExp(`\\b${WHEN} (?:a|an|any|each|every|the) (?:change|piece of work|task) (?:goes in(?: ?to (?:the )?project)?|is (?:accepted|merged|in)|went in)\\b|\\bafter (?:each|every) change\\b`, "i"), "merged"],
  [new RegExp(`\\b${WHEN} (?:a|an|any|each|every|the)?\\s*(?:new )?(?:report|error|complaint|fault)s? (?:comes? in|arrives?|is reported)\\b|\\b${WHEN} (?:a customer|somebody|someone) (?:reports|complains)(?: (?:something|about something))?\\b`, "i"), "signal"],
  [new RegExp(`\\b${WHEN} (?:work|something|a task|somebody|an agent) (?:gets|is) stuck\\b`, "i"), "parked"],
  [new RegExp(`\\b${WHEN} (?:nobody|no one|everybody|the team) (?:has (?:anything|nothing|any work)(?: left)? ?(?:to do)?|is (?:idle|free|done))\\b`, "i"), "idle"],
]

function timeIn(text: string): { time: string | null; rest: string } {
  const found = AT.exec(text)
  if (!found) return { time: null, rest: text }
  const [all, hours, minutes, half, word] = found
  let time: string | null = null
  if (word) time = NUMBER[word.toLowerCase()]!
  else {
    const late = /^p/i.test(half ?? "")
    const early = /^a/i.test(half ?? "")
    const hour = Number(hours) === 12 && early ? 0 : late && Number(hours) < 12 ? Number(hours) + 12 : Number(hours)
    if (hour < 24 && Number(minutes ?? 0) < 60) time = `${String(hour).padStart(2, "0")}:${minutes ?? "00"}`
  }
  return time ? { time, rest: text.slice(0, found.index) + text.slice(found.index + all.length) } : { time: null, rest: text }
}
const tidy = (text: string): string => {
  const words = text.replace(/\s+/g, " ").replace(/\s+([,.;:])/g, "$1").replace(/^[\s,.;:-]*(?:then|and|please)?[\s,.;:-]*/i, "").replace(/[\s,;:-]+$/, "").trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Takes the time or the event out of a sentence. Nothing is guessed: without one of them both are null. */
export function understand(sentence: string): Understood {
  for (const [sign, event] of EVENT) if (sign.test(sentence)) return { cron: null, event, what: tidy(sentence.replace(sign, "")) }
  for (const [sign, cron] of OFTEN) {
    const found = sign.exec(sentence)
    if (!found) continue
    const day = DAY_NAMES.indexOf((found[1] ?? "").toLowerCase()) + 1
    const { time, rest } = timeIn(sentence.slice(0, found.index) + sentence.slice(found.index + found[0].length))
    const line = cron(day)
    const at = time ?? (day ? PART_OF_DAY[(found[2] ?? "").toLowerCase()] : undefined)
    const [, , date] = line.split(" ")
    if (!at) return { cron: line, event: null, what: tidy(rest) }
    if (date !== "*") return { cron: line.replace(/^\d+ \d+/, `${Number(at.slice(3))} ${Number(at.slice(0, 2))}`), event: null, what: tidy(rest) }
    const now = readCron(line)
    return { cron: writeCron({ ...now, time: now.often === "hour" ? `00:${at.slice(3)}` : at }), event: null, what: tidy(rest) }
  }
  return { cron: null, event: null, what: tidy(sentence) }
}

/** A short name out of what is to be done. It is only for lists, and can be changed. */
export function nameFor(what: string): string {
  const first = what.trim().split(/[.!?\n]/)[0]!.trim()
  if (first.length <= 60) return first
  const cut = first.slice(0, 60)
  return `${cut.slice(0, cut.lastIndexOf(" ") > 20 ? cut.lastIndexOf(" ") : 60)}…`
}
/** How often it can begin in a day at most, for a limit that does not stop it halfway. */
export const oftenEnough = (cron: string | null): number => (cron === null ? 10 : readCron(cron).often === "hour" ? 24 : 1)
