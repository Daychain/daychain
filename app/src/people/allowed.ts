// What an outside agent may do, in the words of a person. The form of it is in api/operations/models.ts.

import type { Item } from "../calls"
import { clock, dayLabel, plural } from "../format"

export type Program = Item<"programs.list">
export type Grant = Program["grant"]
export type Hours = NonNullable<Grant["limits"]["hours"]>

export const DAY = 86_400_000
/** The sets that stand for many operations. Everything else in `may` is one operation by its name. */
export type Much = "look" | "work" | "run"
const SETS: readonly string[] = ["look", "work", "run"]

/** `never` is what the factory makes of the set: it refuses a program that was given less, and with everything it asks a person. */
export const MUCH: readonly { id: Much; title: string; says: string; never: string }[] = [
  { id: "look", title: "Only look", says: "It reads what its person may read.", never: "Never: start or change anything." },
  { id: "work", title: "Work with the team", says: "It reads, talks, starts goals, answers questions and reviews changes.", never: "Never: put live, keys, protection, people." },
  { id: "run", title: "Everything but decisions", says: "It does all that needs no person. What needs one becomes a question.", never: "Asks first: put live, keys, protection, people." },
]

export const muchOf = ({ may }: Pick<Grant, "may">): Much => (may.includes("run") ? "run" : may.includes("work") ? "work" : "look")
/** What it may do beside the set, each by the name of the operation. */
export const extrasOf = ({ may }: Pick<Grant, "may">): string[] => may.filter((name) => !SETS.includes(name))

const MAY: Record<Much, string> = { look: "Read, and nothing else.", work: "Read, talk, start goals, answer questions and review.", run: "Everything that needs no person." }
/** "Read, talk … Never: put live, keys, protection, people". Somebody who only looks can give no more than that. */
export function sayMay(grant: Grant): string {
  const much = grant.role === "viewer" ? "look" : muchOf(grant)
  const { never } = MUCH.find(({ id }) => id === much)!
  // One by one it may have been given something that the line would deny.
  return extrasOf(grant).length ? MAY[much] : `${MAY[much]} ${never}`
}

const usd = (amount: number): string => `${Number.isInteger(amount) ? amount : amount.toFixed(2)} ${amount === 1 ? "dollar" : "dollars"}`

/** "10 dollars a day, 5 for a goal. 1.80 dollars today". The one place beside the limits themselves where the design has amounts. */
export function sayLimit({ grant: { limits }, usedToday }: Pick<Program, "grant" | "usedToday">): string {
  const { usdPerDay, usdPerGoal, goalsPerDay } = limits
  const most = usdPerDay === null ? (usdPerGoal === null ? "Only the limits of the factory." : `${usd(usdPerGoal)} for a goal.`) : `${usd(usdPerDay)} a day${usdPerGoal === null ? "" : `, ${usdPerGoal} for a goal`}.`
  const goals = goalsPerDay === null ? "" : ` ${plural(goalsPerDay, "goal", "goals")} a day.`
  return `${most}${goals} ${usedToday.usd ? `${usd(usedToday.usd)} today.` : "Nothing used today."}`
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
export const dayName = (day: number): string => DAYS[day - 1] ?? ""
/** "Monday to Friday, 09:00 to 18:00" */
export function sayHours({ from, to, days }: Hours): string {
  const all = [...days].sort((a, b) => a - b)
  const inRow = all.length > 2 && all.every((day, i) => !i || day === all[i - 1]! + 1)
  const which = all.length === 7 ? "Every day" : inRow ? `${dayName(all[0]!)} to ${dayName(all.at(-1)!)}` : all.map(dayName).join(", ")
  return `${which}, ${from} to ${to}`
}

const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long" })
const dayAndYear = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" })
/** A day that is to come: "27 March", and the year when it is another one. */
export const sayDay = (at: number, now: number): string => (new Date(at).getFullYear() === new Date(now).getFullYear() ? day : dayAndYear).format(at)

/** "Since yesterday, 17:45. Until 27 March." */
export function sayTimes({ made, grant, state }: Program, now: number): string {
  const label = dayLabel(made, now)
  const time = clock(made)
  const since = label === "Today" || label === "Yesterday" ? `${label.toLowerCase()}, ${time}` : sayDay(made, now)
  return `Since ${since}. ${grant.ends > now ? "Until" : "It ended on"} ${sayDay(grant.ends, now)}.${state === "waits" ? " It has not come in yet." : ""}`
}
/** What an outside agent is given at first: the same that `daychain connect` proposes. A test compares it with api/contract.ts. */
export const firstGrant = (now: number): Grant => ({ role: "member", may: ["work"], projects: null, limits: { usdPerDay: 10, usdPerGoal: 5, goalsPerDay: 10, callsPerMinute: 120, hours: null }, ends: now + 90 * DAY })

/** Whether `next` gives something that `had` did not. The factory decides it; this only says in advance that a yes will be needed. */
export function isMore(had: Grant, next: Grant): boolean {
  const RANK = { viewer: 0, member: 1, owner: 2 }
  const over = (a: number | null, b: number | null): boolean => b !== null && (a === null || a > b)
  const rank: Record<Much, number> = { look: 0, work: 1, run: 2 }
  return (
    RANK[next.role] > RANK[had.role] ||
    rank[muchOf(next)] > rank[muchOf(had)] ||
    extrasOf(next).some((name) => !had.may.includes(name)) ||
    (had.projects !== null && (next.projects === null || next.projects.some((id) => !had.projects!.includes(id)))) ||
    over(next.limits.usdPerDay, had.limits.usdPerDay) ||
    over(next.limits.usdPerGoal, had.limits.usdPerGoal) ||
    over(next.limits.goalsPerDay, had.limits.goalsPerDay) ||
    over(next.limits.callsPerMinute, had.limits.callsPerMinute) ||
    (had.limits.hours !== null && JSON.stringify(next.limits.hours) !== JSON.stringify(had.limits.hours)) ||
    next.ends > had.ends
  )
}
