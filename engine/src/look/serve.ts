// The addresses for looking in, as serve.ts gives them out over the socket.
//
//   GET /waiting?after=&limit=         each task that does not go on: why, for what it waits, what would help
//   GET /waiting/:id                   the same for one goal or task, also when it goes on or is over
//   GET /questions?state=&goal=        every question, with who answered what, and whether the work went on with it
//   GET /questions/:id
//   GET /commands                      the log of actions: who gave which command, and what it answered
//   GET /attempts/:id/patch            what a try handed in; ?against=<id>: what differs between that other try and this one
//   GET /attempts/:id/brief            which rules, notes and skills a session was given, in which version
//   GET /checks                        the checks that somebody had run by themselves, the newest first
//   GET /checks/:id                    one of them, with what it said
//   GET /computers                     every closed computer that runs, for which work, and what it uses
//   GET /usage?by=&from=&to=&limit=    what the work cost, by goal, task, day, person, program, model or role
//   GET /forecast                      what the open goals will probably still cost
//   GET /breakers                      models that are left alone for a while
//   GET /memory?find=&kind=&after=     what the factory remembers
//   GET /memory/:id                    one note with its earlier versions
//   GET /skills                        each skill, who has it, how often it was opened, and why nobody can
//   GET /skills/loads                  who opened which skill in which attempt
//   GET /outcomes?from=&to=            how well the work goes
//
// Lists with numbers come newest first and go on with ?before=. With ?after=
// they come oldest first instead, for whoever follows them.

import type { MemoryKind } from "../contract"
import type { Look } from "./index"
import { SPLITS, type SplitBy } from "./usage"

export type Ask = { path: readonly (string | undefined)[]; /** Null when it is not in the address. */ word(name: string): string | null; /** A whole number, or an error for the one who asks. */ number(name: string): number | undefined; limit: number }
/** What the address stands for. `undefined`: nothing here. A string: there is no such thing, in words. */
export type Seen = { value: unknown } | string | undefined

const KINDS: readonly string[] = ["plan", "decision", "finding", "lesson", "note", "skill"] satisfies MemoryKind[]
const STATES = ["open", "answered", "withdrawn", "settled"] as const

export class WrongAsk extends Error {}
const oneOf = <T extends string>(name: string, value: string | null, all: readonly T[]): T | undefined => { if (value === null) return undefined; if (!all.includes(value as T)) throw new WrongAsk(`"${name}" is one of ${all.join(", ")}.`); return value as T }

export async function see(look: Look, { path: [area, id, item], word, number, limit }: Ask): Promise<Seen> {
  const place = () => ({ after: number("after"), before: number("before"), limit }), found = (value: unknown, otherwise: string): Seen => (value === null ? otherwise : { value })
  if (id === undefined) switch (area) {
    case "waiting": return { value: look.waiting({ after: word("after") ?? undefined, limit }) }
    case "questions": return { value: look.questions({ ...place(), state: oneOf("state", word("state"), STATES), goal: word("goal") ?? undefined }) }
    case "commands": return { value: look.commands(place()) }
    case "checks": return { value: look.checks(limit) }
    case "computers": return { value: await look.computers() }
    case "usage": { const by = oneOf<SplitBy>("by", word("by"), SPLITS); return by && { value: look.split(by, { from: number("from"), to: number("to") }, limit) } }
    case "forecast": return { value: look.forecast() }
    case "breakers": return { value: look.breakers() }
    case "memory": return found(look.notes({ find: word("find") ?? undefined, kind: oneOf("kind", word("kind"), KINDS) as MemoryKind | undefined, after: word("after") ?? undefined, limit }), "The note after which it should go on is not in this list any more.")
    case "skills": return { value: look.skills() }
    case "outcomes": return { value: look.outcomes(number("from") ?? 0, number("to") ?? Number.MAX_SAFE_INTEGER) }
  } else if (item === undefined) switch (area) {
    case "waiting": return found(look.why(id), "There is no such goal or task.")
    case "checks": return found(look.check(id), "There is no such run of a check.")
    case "questions": return found(look.question(id), "There is no such question.")
    case "memory": return found(await look.note(id), "There is no such note.")
    case "skills": return id === "loads" ? { value: look.loads(place()) } : undefined
  } else if (area === "attempts" && /^[1-9]\d{0,14}$/.test(id)) switch (item) {
    case "patch": { const against = number("against"); return { value: against === undefined ? look.patch(Number(id)) : await look.between(against, Number(id)) } }
    case "brief": return { value: look.brief(Number(id)) }
  }
  return undefined
}
