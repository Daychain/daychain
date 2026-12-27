// What a person is called for: something waits for them, something is finished, something is stuck, and somebody answered what they
// asked before they left. Never work that goes on by itself. The factory keeps what somebody was told, for each person, with their choices and quiet hours, so it is the same on every
// device; and what waits is the list of Home, so a message never says something else than the number.
//
// The desktop app and a browser both read it here. How often somebody is called at most is decided by whoever shows it.

import type { Id } from "@protocol"
import type { Item, Why } from "../../../shell/ui/calls"
import { isAbout } from "../ask/given"
import { lineOf } from "../ask/line"
import { callsOf, type Got, type Happening, type Output } from "../calls"
import type { Factory } from "../factory"
import { waitingThings } from "../waiting"

export type Alert = {
  /** The same for the same thing, also on another day and in another window. */
  id: string
  kind: Why
  says: string
  /** What it opens. Its factory is said by whoever shows it. */
  to: { kind: Exclude<Item["kind"], "home" | "factory">; id: Id; in: Id | null } | null
}
export type Way = "app" | "browser"

const LIST = { unread: true, limit: 100 } as const
const TROUBLE = { limit: 100 } as const
const NOTHING = {} as const
/** That something was finished yesterday calls nobody any more. What waits for somebody does, however old it is. */
const OLD_MS = 24 * 3_600_000
/** The list is written a moment after the thing itself happened. */
const AFTER_MS = 1_500

const lacks = (got: Got<unknown>): boolean => got.is === "failed" && ["protocol", "not-built", "not-found"].includes(got.why.code)

// ── Quiet hours, in the time of the factory ──────────────────────────────────

const minutes = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
function minuteIn(zone: string, at: number): number {
  const read = (timeZone: string) => minutes(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at))
  try {
    return read(zone)
  } catch {
    return read("UTC")
  }
}
/** How long it is quiet from now on, in milliseconds. 0: it is not. Both ends the same: never. */
export function quietFor(quiet: { from: string; to: string } | null, zone: string, at: number): number {
  if (!quiet || quiet.from === quiet.to) return 0
  const [now, from, to] = [minuteIn(zone, at), minutes(quiet.from), minutes(quiet.to)]
  const holds = from < to ? now >= from && now < to : now >= from || now < to
  return holds ? ((to - now + 1440) % 1440) * 60_000 - (at % 60_000) : 0
}

// ── What it is now ───────────────────────────────────────────────────────────

type Notice = Output<"notices.list">["items"][number]
const KINDS: Record<string, Why> = { question: "needs_you", improvement: "needs_you", message: "answered", trouble: "stuck" }

/** The short name of the question that a notice is about, for as long as the question itself is not known. */
const questionOf = ({ project, about }: Notice): string => {
  const start = `${project}:q:`
  return about.id.startsWith(start) ? about.id.slice(start.length).split(":")[0]! : about.id
}

/**
 * What this person is to be told now, the oldest first. "not-there": a service from before this list. "unknown": it cannot be said now, so
 * nothing is told and nothing taken back, which is also how it is in the quiet hours.
 */
export function alertsOf(factory: Factory, way: Way, at = Date.now()): Alert[] | "unknown" | "not-there" {
  const { reads } = callsOf(factory)
  const [list, rules, about, trouble] = [reads.get("notices.list", LIST), reads.get("notices.settings", NOTHING), reads.get("factory.about", NOTHING), reads.get("trouble.list", TROUBLE)]
  if (lacks(list) || lacks(rules)) return "not-there"
  if (list.is !== "there" || rules.is !== "there") return "unknown"
  if (!rules.data.ways.some((each) => each.way === way && each.on)) return []
  if (rules.data.quiet && (about.is !== "there" || quietFor(rules.data.quiet, about.data.zone, at))) return "unknown"

  const { things, unknown } = waitingThings.get()
  const mine = things.filter((thing) => thing.factory === factory)
  const sure = !unknown.some((each) => each.factory === factory)
  const waits = mine.flatMap((thing) => (thing.kind === "question" ? [thing.question] : []))
  const alerts: Alert[] = []
  for (const notice of [...list.data.items].reverse()) {
    const { kind } = notice.about
    // It sums up what was held back in the quiet hours. All of that stands here by itself.
    if (kind === "summary") continue
    const id = `${notice.id}:${notice.at}`
    if (kind === "question") {
      const question = waits.find((each) => each.project === notice.project && isAbout(each, notice.about.id))
      // Answered a moment ago, or not for this person.
      if (sure && !question) continue
      alerts.push({ id, kind: "needs_you", says: notice.says, to: { kind: "question", id: question?.id ?? questionOf(notice), in: notice.project } })
      continue
    }
    if (at - notice.at > OLD_MS) continue
    if (kind === "trouble" && trouble.is === "there" && !trouble.data.items.some((each) => each.id === notice.about.id)) continue
    const to = kind === "goal" || kind === "message" ? { kind, id: notice.about.id, in: notice.project } as const : null
    alerts.push({ id, kind: KINDS[kind] ?? "finished", says: notice.says, to })
  }
  // What asks for a yes stands at Home beside the questions and is counted with them. No notice is written for it.
  if (rules.data.about.includes("question"))
    for (const thing of mine) {
      if (thing.kind === "question") continue
      const own = thing.kind === "request" ? thing.ask.id : thing.kind === "proposal" ? thing.proposal.id : (thing.approval.digest ?? "")
      alerts.push({ id: `${thing.kind}:${own}`, kind: "needs_you", says: `Waits for your yes: ${lineOf(thing).title}`, to: { kind: "question", id: own, in: null } })
    }
  return alerts
}

/** Calls `changed` whenever it can be something else. It keeps a line open while no window is in view: this is what has to tell a person. */
export function watchAlerts(factory: Factory, changed: () => void): () => void {
  const { reads, hear } = callsOf(factory)
  let ends: ReturnType<typeof setTimeout> | undefined
  let after: ReturnType<typeof setTimeout> | undefined
  const tell = (): void => {
    clearTimeout(ends)
    const [rules, about] = [reads.get("notices.settings", NOTHING), reads.get("factory.about", NOTHING)]
    const quiet = rules.data && about.data ? quietFor(rules.data.quiet, about.data.zone, Date.now()) : 0
    if (quiet) ends = setTimeout(tell, quiet + 1_000)
    changed()
  }
  const happened = ({ type }: Happening): void => {
    const kind = type.split(".")[0]!
    const told = reads.get("notices.settings", NOTHING).data?.about ?? []
    const speaks = kind === "message" || kind === "turn"
    if (!["goal", "release", "trouble", "limit", "improvement"].includes(kind) && !(speaks && (told.includes("message") || told.includes("answer")))) return
    after ??= setTimeout(() => {
      after = undefined
      reads.look("notices.list", LIST)
    }, AFTER_MS)
  }
  const stops = [
    reads.watch("notices.list", LIST, tell),
    reads.watch("notices.settings", NOTHING, tell),
    reads.watch("factory.about", NOTHING, tell),
    reads.watch("trouble.list", TROUBLE, tell),
    // A message has the name of its factory at the top.
    reads.watch("factory.status", NOTHING, changed),
    waitingThings.subscribe(changed),
    hear(happened),
  ]
  return () => {
    clearTimeout(ends)
    clearTimeout(after)
    for (const stop of stops) stop()
  }
}

/** What is new since the last look, and what is dealt with. Keeps in `known` what was told, by what it was called there. */
export function sinceLast<T>(now: readonly T[], known: Set<string>, idOf: (one: T) => string): { tell: T[]; gone: string[] } {
  const ids = new Set(now.map(idOf))
  const gone = [...known].filter((id) => !ids.has(id))
  const tell = now.filter((one) => !known.has(idOf(one)))
  for (const id of gone) known.delete(id)
  for (const id of ids) known.add(id)
  return { tell, gone }
}
