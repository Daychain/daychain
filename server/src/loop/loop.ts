// Puts the parts of this folder together. One list for each project, one row of numbers for all.

import type { Database } from "bun:sqlite"
import type { Id, Millis } from "../protocol"
import { no } from "../no"
import type { Factory } from "./factory"
import { type Edit, openImprovements, unread } from "./improvements"
import { SAID_MS, TICK_MS } from "./numbers"
import { openProgress } from "./progress"
import { publicText } from "./public"
import { openResults } from "./results"
import { openSame } from "./same"
import { openStart } from "./start"
import { openStore } from "./store"
import type { Change, Fact, Improvement, Issue, PublicText, Report, Said, Settings, Source, State, Taken, Way, Who, Whole } from "./types"
import { quote, typed } from "./words"

export type LoopOptions = {
  /** An open database of the service. The tables here are made and kept up by store.ts. */
  db: Database
  factory: Factory
  now?: () => Millis
  /** How often it looks by itself. Null: only when tick() is called. */
  everyMs?: number | null
  /** Hears what did not work, for the log of the service. */
  trouble?: (project: Id | null, line: string) => void
}

/** What a person or the foreman may change by hand. Left out: stays. */
export type { Edit }

/**
 * Everything that changes something throws a No of server/src/no.ts when it may not be: "not-found", "wrong", "not-now", "settled", "person-only".
 * `seen` is Improvement.version as the person saw it. If it changed since then, "changed" comes back with the improvement as it is now.
 */
export interface Loop {
  // ── What comes in ──────────────────────────────────────────────────────────

  /** Takes a report. Written down when this returns. Also from outside: such a report opens, starts, joins and closes nothing. */
  put(report: Report): Taken
  /**
   * Runs `work` in one transaction with the mark that this message was taken: both are written or none. `first: false` when it was here before; then
   * `work` does not run. put() and tables of your own in the same database belong inside. `work` waits for nothing. Marks are kept for 30 days.
   */
  once<T>(source: Source, delivery: string, work: () => T): { first: true; gave: T } | { first: false }
  /** Whether this message was taken. Only to look; once() decides. */
  seen(source: Source, delivery: string): boolean

  // ── Reading ────────────────────────────────────────────────────────────────

  get(number: number): Whole | null
  /** In the order in which they are worked on, group after group. `notes`: what the list itself has to say, for example that some reports were only counted. */
  list(o: { project: Id; states?: State[]; limit?: number; after?: number }): { items: Improvement[]; next: number | null; notes: string[] }
  /** What was reported, the newest first, each with the improvement on top of it. `by`: only what this person said, or with `through` only what this program said for them. */
  reports(o: { project: Id; by?: { id: Id; through?: string }; before?: number; limit?: number }): { items: (Said & { number: number })[]; next: number | null }
  /** Which project is Daychain itself. What people report about Daychain in any project goes there. Null: none is. */
  home(): Id | null
  /** The improvement that has this fact, or the one that it is part of. */
  find(project: Id, fact: Fact): number | null
  /** The only words that may leave. `public`: strangers can read that place. */
  textFor(number: number, place: { public: boolean }): PublicText
  /** What happened after this number, the oldest first. Reads again after a restart from the last number that was stored. */
  changes(o: { after: number; limit?: number; project?: Id }): Change[]
  /** Told after it is written down. Only a nudge: what counts is changes() and get(). `change` is null when a report only counted up. Gives back what ends it. */
  follow(hear: (what: { project: Id; number: number; change: Change | null }) => void): () => void

  // ── Deciding ───────────────────────────────────────────────────────────────

  /** Understood: from now on it stands in the order. The foreman or a person. */
  look(number: number, o: Edit, by: Who): Improvement
  /** From outside only the title, for one whose words came from there. */
  edit(number: number, o: Edit & { seen?: number }, by: Who): Improvement
  /** first: before every other. null: where the points put it. Only a person. */
  place(number: number, where: "first" | null, by: Who): Improvement
  /** `from` becomes part of `into`. The foreman gives a reason, and may join nothing that came from outside. */
  join(from: number, into: number, why: string, by: Who): Improvement
  /** Takes it out of the one that it is part of. Both have their own reports again, and nobody but a person puts them together again. */
  part(number: number, by: Who): Improvement
  decline(number: number, why: string, by: Who): Improvement
  /** Brings back what was put aside, went quiet or was called better. `held`: why it does not begin by itself all the same, for a decision that was made elsewhere. */
  open(number: number, why: string, by: Who, held?: string | null): Improvement
  /** Somebody saw it again after the repair. */
  back(number: number, why: string, by: Who, held?: string | null): Improvement
  /** Nothing of it leaves the factory. Null takes that back. */
  keepHere(number: number, why: string | null, by: Who): Improvement
  /** The issue that stands for it outside, or that there is none any more. Refused for one that has to stay here. */
  link(number: number, issue: Issue | null, by: Who): Improvement
  /** It was repaired in another way than by a goal of it, or the repair of its goal is in use where nobody can see that. It is watched from now on. */
  repaired(number: number, o: { how: "said" | "lesson"; note: string; revision: string | null }, by: Who): Improvement

  // ── Starting ───────────────────────────────────────────────────────────────

  /** Makes a goal of it now. Twice is the same goal. */
  start(number: number, o: { budgetUsd?: number; seen?: number }, by: Who): Promise<Whole>
  /** Others that are open and use much the same words. A proposal and no more: only a person or the foreman says that they are the same. */
  like(number: number): { number: number; title: string }[]
  /** Those that this program reported for somebody, and those with all of these words. Also numbers that are part of another one. */
  from(project: Id, program: string): number[]
  saying(project: Id, words: string): number[]
  /** The one that waits for a yes, unless the project is switched off. Never more than one. */
  asks(project: Id): Improvement | null
  /** Since when it does. */
  asked(project: Id): Millis | null
  /** Why the next one has not begun yet, in a sentence. Null: it is switched off, or nobody has looked since the service began. */
  waits(project: Id): string | null
  /** What a yes to its start would count for, besides its title. Other lines mean that it is something else by now. */
  restsOn(number: number): string[]
  /** Not now: this one is not asked about again for a week, and nothing else for a day. */
  later(number: number, by: Who): Improvement
  settings(project: Id): Settings
  /** Only a person, and the calls let only an owner. */
  set(project: Id, way: Way, by: Who): Settings
  /** Says that this project is Daychain itself, or that it is not. Only one can be. */
  setHome(project: Id, is: boolean, by: Who): void
  /** The project is taken off the list: its improvements go with everything about them. */
  forget(project: Id): void

  /** Everything that goes on by itself, once. Runs by itself; call it when an engine says that a goal ended. Two at a time are one. */
  tick(): Promise<void>
  /** Resolves when nothing of it uses the database any more. The database is closed by whoever opened it. */
  close(): Promise<void>
}

export function openLoop(o: LoopOptions): Loop {
  const now = o.now ?? Date.now, { factory } = o, said = new Map<string, Millis>()
  /** An engine that is off is off at every look. It is said once an hour. */
  const trouble = (project: Id | null, line: string): void => {
    for (const [what, at] of said) if (now() - at >= SAID_MS) said.delete(what)
    if (said.has(`${project} ${line}`)) return
    said.set(`${project} ${line}`, now())
    o.trouble?.(project, line)
  }
  const store = openStore(o.db, now), same = openSame(store), life = openImprovements(store, same, now), results = openResults(store, now)
  const starter = openStart({ store, life, factory, now, trouble }), progress = openProgress({ store, starter, results, factory, now, trouble })
  const every = o.everyMs === undefined ? TICK_MS : o.everyMs, timer = every === null ? null : setInterval(() => void progress.tick().catch(error => trouble(null, `The list of improvements could not look: ${error instanceof Error ? error.message : String(error)}`)), every)
  timer?.unref?.()

  const { put, once, seen, find, list, reports, look, edit, place, join, part, decline, open, keepHere, link, repaired, later, from, saying, like } = life
  return {
    put, once, seen, find, list, reports, look, edit, place, join, part, decline, open, keepHere, link, repaired, later, from, saying, like,
    get: life.whole,
    textFor(number, at) {
      const one = life.get(number), own = store.sum(number)
      return publicText(one, { hole: own.hole, kept: own.stays, unread: store.row(number)!.words_by === null ? null : unread(store.row(number)!.words_by!, number), hide: factory.hide(one.project) }, at)
    },
    changes: ({ after, limit = 100, project }) => store.changes(after, Math.max(1, Math.min(1_000, limit)), project),
    follow: hear => store.follow(hear),
    back: (number, why, by, held = null) => life.decide(number, r => {
      if (by.kind !== "person" && by.kind !== "foreman") no("person-only", "Only a person here or the foreman says that it came back.")
      if (r.state !== "watching" && r.state !== "better") no("not-now", "Only something that was repaired can come back.", { now: life.get(number) })
      const words = typed(why, 500)
      results.back(r, by, `${by.name} says so${words ? `: ${quote(words, 500)}` : "."}`, held)
    }),
    start: starter.start,
    asks: project => { const number = starter.asks(project); return number === null ? null : life.get(number) },
    asked: project => { const number = starter.asks(project); return number === null ? null : (store.one<{ at: Millis | null }>("SELECT max(at) at FROM loop_news WHERE improvement=? AND kind='asks'", number)?.at ?? life.get(number)?.changed ?? null) },
    settings: starter.settings,
    waits: starter.waits,
    restsOn: starter.restsOn,
    set: starter.set,
    home: store.home,
    setHome(project, is, by) {
      if (by.kind !== "person") no("person-only", "Only a person here says which project is Daychain itself.")
      store.setHome(project, is)
    },
    forget: store.forget,
    tick: progress.tick,
    close: () => { if (timer) clearInterval(timer); return progress.close() },
  }
}
