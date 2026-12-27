// What a promise may say about the world before it is tried, and what a fixed
// rule can say about that. The world is made ready around the product: nothing
// may be put into the product for it.

import type { Assertion } from "../computer/contract"
import type { Millis } from "../contract"
import { unquoted } from "./text"

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const NOW = new RegExp(`^(?:(${DAYS.join("|")})|(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])) ([01]\\d|2[0-3]):([0-5]\\d)$`)

/** The next such moment in this zone. Never one that has passed: a browser would throw away what was kept until then. Null when it is not written like that. */
export function momentOf(now: string, zone: string, from: Millis): Millis | null {
  const [, day, month, date, hour, minute] = NOW.exec(now) ?? []
  if (!hour) return null
  const local = new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "long", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
  // Steps of a quarter reach every zone and both ends of summer time. The minutes are looked for in the last quarter.
  for (let at = Math.ceil(from / 60_000) * 60_000, end = from + 367 * 86_400_000; at < end; ) {
    const part = Object.fromEntries(local.formatToParts(at).map(({ type, value }) => [type, value]))
    const right = day ? part["weekday"] === day : part["month"] === month && part["day"] === date
    if (right && part["hour"] === hour && part["minute"] === minute) return at
    const quarter = 15 * 60_000
    at = right && part["hour"] === hour ? at + 60_000 : at % quarter ? at + 60_000 : at + quarter
  }
  return null
}

/** The world of a promise in plain words, for whoever makes the product, tests it or reads its code. */
export function givenText({ now, before = [], visitors = [] }: NonNullable<Assertion["given"]>): string {
  const who = visitors.map(({ name, on }) => `${name} ${on === "phone" ? "on a phone" : "at a computer"}`)
  return ["When it is tried:", ...(now ? [`it is ${now} for the product and everybody who uses it.`] : []), ...(before.length ? [`This was done earlier, in the way that the README tells the owner: ${before.join(" ")}`] : []), ...(who.length ? [`Who uses it: ${who.join(", ")}.`] : [])].join(" ")
}

/** What is seen belongs in the promise itself. Here it would be the answer before the question. */
const SEEN = /\b(?:sees?|shows?|shown|displays?|displayed|appears?|appeared|the (?:page|list|screen|answer) (?:says|has|contains)|is (?:refused|rejected|visible|hidden))\b/i
/** Time that nobody waits for. */
const PASSES = /\b(?:\d+|two|three|five|ten|fifteen|twenty|thirty|sixty|an?|one|some|several) (?:minutes?|hours?|days?|weeks?|months?) (?:later|go(?:es)? by|pass(?:es)?|after)\b|\bafter (?:\d+|two|three|five|ten|fifteen|twenty|thirty|sixty|an?|one) (?:minutes|hours?|days?|weeks?|months?)\b|\b(?:the next (?:day|morning|week)|midnight)\b/i

export function givenFaults({ behaviour, given, surface }: Assertion): string[] {
  const faults: string[] = [], { now, before = [], visitors = [] } = given ?? {}
  if (now !== undefined && !(NOW.test(now) && !now.startsWith("02-29") && !/^(?:02-30|02-31|04-31|06-31|09-31|11-31)/.test(now))) faults.push(`"now" must look like "Tuesday 08:30" or "12-25 10:00", not ${JSON.stringify(now).slice(0, 60)}`)
  const passes = unquoted(behaviour).match(PASSES)?.[0]
  if (now === undefined && passes) faults.push(`"${passes}" lets time go by; give the day and time at which it begins as "now", then whoever tries it can do that`)
  for (const sentence of before) {
    const seen = unquoted(sentence).match(SEEN)?.[0]
    if (seen) faults.push(`"${seen}" in "before" is about what is seen; say there only what somebody did, and what is seen in the behaviour`)
  }
  if (surface !== "web" && visitors.length) faults.push("only the web surface has visitors")
  if (new Set(visitors.map(({ name }) => name.toLowerCase())).size !== visitors.length) faults.push("two visitors have the same name")
  if (visitors.length > 1) for (const { name } of visitors) if (!behaviour.toLowerCase().includes(name.toLowerCase())) faults.push(`the visitor "${name}" does nothing in the behaviour; name them there or leave them out`)
  return faults
}

/**
 * What a product gets only so that somebody can try it. Not a fault where the goal, the product or its owner speaks of it.
 * Words that a shop, a form or a log has as well, such as a seed, a sample or the level DEBUG, only count next to what makes them an aid.
 */
const AIDS = /\b(?:(?:sample|seed|placeholder) (?:data|appointments?|bookings?|users?|accounts?|customers?|entr(?:y|ies)|content)|demo(?:nstration)?|dummy|fake|mock(?:ed)?|simulat\w+|sandbox|debug (?:mode|page|setting|menu|button|view)|seeded|test (?:mode|data|appointment|booking|user|account|customer|setting|option|clock|site|launch)|(?:set|change|override) the (?:clock|current time)|example (?:data|appointment|booking|entry))\b/gi
/** "I do not want a sample appointment" asks for none. */
const REFUSES = /\b(?:no|not|never|without|none|cannot)\b|n't\b/i
export const wishedIn = (texts: string[]): string => texts.flatMap(text => text.split(/(?<=[.!?])\s+|\n+/)).filter(sentence => !REFUSES.test(sentence)).join("\n")
export const aidsIn = (text: string, wished: string): string[] => [...new Set((unquoted(text).match(AIDS) ?? []).map(word => word.toLowerCase()))].filter(word => !wished.toLowerCase().includes(word.split(" ")[0] === "test" ? word : word.replace(/(?:ed|ing|s)$/, "")))

/** A title is read by the owner. This is only how code can tell that it is no sentence, or one for programmers. */
const JARGON = /\b(?:GET|POST|PUT|PATCH|DELETE|HTTP|JSON|API|URL|viewport|pixels?|endpoint|status \d{3}|[45]\d\d)\b|(?:^|\s)\/[a-z]/
export function titleFaults(title: string, who = "you"): string[] {
  const faults: string[] = [], jargon = title.match(JARGON)?.[0]?.trim()
  if (title.split(/\s+/).length < 4) faults.push(`the title "${title}" is a heading; write one plain sentence that is true once it works, such as "A time that is taken cannot be booked again"`)
  if (jargon) faults.push(`"${jargon}" in the title means nothing to the person who reads it`)
  if (who.toLowerCase() !== "you" && /^you\b/i.test(title)) faults.push(`"you" in a title is the owner, and here it is about ${who}; say it of them`)
  return faults
}
