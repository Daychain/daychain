// Puts the list of improvements into the service: its tables, the engines behind it, the window on GitHub, what the factory reports by itself, and the
// calls. service.ts gives it what it needs and hands the answers on; nothing else of the service knows this folder.
//
// Everything is off until an owner says something else: no improvement begins by itself, and nothing is read from or written to a place outside.

import type { Database } from "bun:sqlite"
import type { ApiOptions, Handlers } from "../../../api/contract"
import type { EngineSnapshot } from "../../../engine/src/contract"
import type { Use } from "../../../vault/contract"
import { no } from "../no"
import type { Id, Millis } from "../protocol"
import { loopHandlers } from "./calls"
import { type Behind, realFactory } from "./engines"
import type { News } from "./factory"
import { type GitHub, openGitHub, type TrackerNews } from "./github"
import { GITHUB_KEY } from "./github-hub"
import type { TrackerKind } from "./github-tracker"
import { type Inlets, type InletsOptions, openInlets } from "./inlets"
import { type Loop, openLoop } from "./loop"
import { openSources } from "./sources"
import { idOf, quote } from "./words"

/** What the list tells, for the notices, the events of api/ and the list of what is wrong. */
export type LoopTelling = {
  /** Something that a person has to hear once. */
  notice(news: { kind: "question" | "trouble"; project: Id; id: string; says: string; news: string }): void
  /** An improvement is something else than before, or waits for a yes. Nothing that was reported is in it. */
  event(event: { type: "improvement.changed" | "improvement.asks"; project: Id; id: string; says: string }): void
  /** What does not work at a place outside, and that it works again. */
  trouble(id: string, what: { project: Id; what: string; fix: string | null } | null): void
  log(level: "info" | "warning", line: string): void
}
export type JoinOptions = {
  /** The database of the service. It is closed by whoever opened it, after close(). */
  db: Database
  now?: () => Millis
  /** The projects of the service. Read each time. */
  projects(): { id: Id; name: string }[]
  /** The engine of a project and what is approved there. Null: nothing can work on an improvement of it now. */
  behind(project: Id): Behind | null
  /** Names of the people here. They never leave. */
  people(): string[]
  tell: LoopTelling
  /** The rules of the vault are made again. Called after uses() has changed. */
  permit(): Promise<void>
  /** One request to a tracker, with this key of this project put in by the vault. */
  send(project: Id, secret: string, request: Request): Promise<Response>
  /** Whether the vault has a key with this name that this project may use. Null: it cannot say so now. */
  hasKey(project: Id, name: string): Promise<boolean | null>
  /** For the record of what left this computer. */
  left(left: { project: Id; host: string; why: string; allowedBy: string; bytes: number }): void
  /** For the addresses to which other services send reports: where their keys lie, whether a project takes something, and where the factory is reached. */
  inlets: { secrets: ApiOptions["secrets"]; takes(project: Id): boolean; address(): string | null; here(): string } & Pick<InletsOptions, "sealer" | "trouble">
  /** How often it looks by itself. Null: only when tick() is called, for tests. */
  everyMs?: number | null
  /** For tests. */
  trackers?: Record<string, TrackerKind>
}
export type Joined = {
  handlers: Handlers
  loop: Loop
  window: GitHub
  inlets: Pick<Inlets, "fetch" | "keys">
  /** Each picture that an engine gives. */
  see(project: Id, picture: Pick<EngineSnapshot, "goals" | "tasks">): void
  /** The keys that trackers of these projects use, for the vault. `part`: the project's name in its factory. */
  uses(projects: { id: Id; part: string }[]): Use[]
  /** The improvement that waits for a yes in this project, with the two answers as they are typed. For everything that says whether something waits on a person. */
  waiting(project: Id): { id: string; says: string; since: Millis; yes: string; later: string } | null
  /** The project is taken off the list. */
  forget(project: Id): void
  /** Resolves when nothing of it uses the database or a connection any more. */
  close(): Promise<void>
}

export function joinLoop(o: JoinOptions): Joined {
  const { db, tell, everyMs } = o, now = o.now ?? Date.now, clock = everyMs === undefined ? {} : { everyMs }
  const trouble = (project: Id | null, line: string): void => tell.log("warning", project ? `${project}: ${line}` : line)
  const nameOf = (id: Id): string => o.projects().find(project => project.id === id)?.name ?? id

  function news({ news, project, number, kind, says }: News): void {
    tell.notice({ kind: kind === "asks" || kind === "used" ? "question" : "trouble", project, id: idOf(number), says: `${says} (${quote(nameOf(project), 80)})`, news: `improvement:${news}` })
    if (kind === "asks") tell.event({ type: "improvement.asks", project, id: idOf(number), says })
  }
  const factory = realFactory({
    behind: o.behind, tell: news,
    names: project => ({ people: o.people(), words: loop.home() === project ? o.projects().filter(({ id }) => id !== project).map(({ name }) => name) : [] }),
  })
  const loop: Loop = openLoop({ db, factory, now, trouble, ...clock })
  const tracked = (id: string): string => `issues:${id}`
  const outside = ({ news, project, kind, says, fix }: TrackerNews): void => {
    tell.trouble(tracked(news), { project, what: says, fix })
    // It was switched off by itself, and only a person switches it on again. That is a question and not only something that does not work.
    if (kind === "asks") tell.notice({ kind: "question", project, id: tracked(news), says, news: `${tracked(news)}:${now()}` })
  }
  const window = openGitHub({ db, loop, now, send: o.send, left: o.left, tell: outside, clear: news => tell.trouble(tracked(news), null), trouble, ...clock, ...(o.trackers ? { trackers: o.trackers } : {}) })
  const sources = openSources({ loop, engine: project => o.behind(project)?.engine ?? null, now, trouble })

  /** Keys that a person tries at this moment, before a connection stands. */
  const trying = new Map<Id, string>()
  const unfollow = loop.follow(({ project, number, change }) => {
    // What only counted up is no news. Whoever wants to know reads the list.
    if (change && change.what !== "report") tell.event({ type: "improvement.changed", project, id: idOf(number), says: `${idOf(number)}: ${change.says}` })
  })

  const known = (id: Id): void => { if (!o.projects().some(project => project.id === id)) no("not-found", `There is no project ${quote(id, 80)}.`, { at: "project" }) }
  const inlets = openInlets({ db, loop, now, ...o.inlets, project: known, log: line => tell.log("warning", line) })
  const handlers = loopHandlers({
    loop, window, hasKey: o.hasKey, project: known,
    async keys(project, secret) {
      if (secret === null) trying.delete(project); else trying.set(project, secret)
      await o.permit()
    },
  })
  return {
    handlers: { ...handlers, ...inlets.handlers }, loop, window, inlets,
    see: (project, picture) => sources.see(project, picture),
    uses: projects => projects.flatMap(({ id, part }): Use[] => {
      const names = [...new Set([window.get(id)?.key, trying.get(id)].filter(name => name !== undefined))]
      return names.map(secret => ({ secret, by: { kind: "forge", project: part }, how: "door", hosts: GITHUB_KEY.hosts, put: GITHUB_KEY.put, roles: null, as: "factory" }))
    }),
    waiting(project) {
      const one = loop.asks(project), id = one && idOf(one.number)
      return one && { id: id!, says: `Shall ${quote(one.title, 100)} be ${one.kind === "wish" ? "made" : "repaired"} now?`, since: loop.asked(project) ?? one.changed, yes: `daychain improvements:start ${id}`, later: `daychain improvements:later ${id}` }
    },
    forget(project) { inlets.forget(project); window.forget(project); loop.forget(project) },
    async close() {
      unfollow()
      await sources.quiet()
      await window.close()
      await loop.close()
    },
  }
}
