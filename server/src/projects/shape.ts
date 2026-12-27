// The one way in which a factory is changed through the service, whoever asks and by whichever way they come in. A change is worked out on the files
// as they are, told in plain words with everything that it makes different, and written as one version that can be taken back.
//
// A person decides when a protection becomes weaker, when something reaches further, and when it is about what agents are told. Their yes is given to
// the sentences that they read. So the same sentences are worked out once more at the moment of writing, and when they are not the same any more,
// nothing is done.

import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import type { CallAt, Trial, Who } from "../../../api/contract"
import type { Output } from "../../../api/operations"
import { settingOf } from "../../../extend/settings"
import { titled } from "../../../extend/src/settings/index"
import type { Change, Principal, Resolution, Tried, Where } from "../../../factory/src/contract"
import { weigh } from "../../../factory/src/index"
import { plainActor } from "../engines/socket"
import { no } from "../no"
import type { Id } from "../protocol"
import { sayAsks } from "./asks"
import { editOf } from "./edits"
import { one } from "./handlers"
import { type Projects, type Shaped, valueOf } from "./index"

type Edit = Output<"parts.eject">
/** What somebody wants, worked out. */
export type Plan = Pick<Shaped, "change" | "choice" | "name"> & {
  /** Why a person decides it, although the files themselves show nothing weaker. */
  why?: string | null
  /** The same words in another place, so nobody is told anything else. */
  copy?: true
  /** What the owner is asked although no file says anything else. */
  asks?: Tried["asks"]
  /** The words of the new part stand in the request itself, so whoever says yes has them before them. */
  given?: true
}
type Weighed = Plan & { tried: Tried; /** What a person reads. */ says: string[]; why: string | null }
export type Way<I> = {
  /** For the commit. */
  message: (input: I) => string
  /** Runs once to show it and once more to do it. It writes nothing. `by`: whose choice it is, when it is one. */
  work: (where: Where, input: I, by: Principal, id: Id) => Promise<Plan>
  /** The thing as it is now, for whoever says which version they saw. */
  seen?: (where: Where, input: I) => Promise<{ version: string; now: unknown }>
}
export type Shaping<I> = { run(input: I, at: CallAt): Promise<Edit>; would(input: I, at: CallAt): Promise<Omit<Trial, "asks" | "problem">>; decides(input: I, at: CallAt): Promise<string | null> }

/** So many lines about what else is different. The rest is counted, and stands in the files that are shown with it. */
const MOST_ELSE = 20
/** So many requests are remembered with what was read. An older one is looked at again. */
const MOST_ASKS = 1_000
const NOT_YET = "Nothing of it counts before your yes."

export const versionOf = (...parts: unknown[]): string => `v${createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16)}`
const person = ({ id }: Who): Principal => `person:${plainActor(id)}`

export function shaping(projects: Projects) {
  /** What was read before the yes: for a request by its id, and for a person who has just shown that they are there by the call itself. */
  const asked = new Map<Id, string>(), read = new WeakMap<CallAt, string>()
  const whereOf = (id: Id): Where => projects.where(id) ?? no("not-now", "This project is not set up yet. It needs a few answers first.")

  async function weighed<I>(way: Way<I>, where: Where, input: I, at: CallAt, id: Id): Promise<Weighed> {
    const wanted = at.options.if
    if (wanted !== undefined && way.seen) { const { version, now } = await way.seen(where, input); if (version !== wanted) no("changed", "Somebody changed it since you looked. Look at it again.", { at: "if", now }) }
    const by = at.yes ? person(at.yes) : at.caller.kind === "nobody" ? "person:nobody" as const : person(at.caller.person)
    const plan = await way.work(where, input, by, id), weight = valueOf(await weigh(where, plan.change)), tried = plan.asks?.length ? { ...weight, asks: [...weight.asks, ...plan.asks] } : weight, { change, asks } = tried
    const own = change.says.filter(line => line !== NOT_YET), told = own.join("\n"), others = elsewhere(id, at)
    // What a new part says about itself is not said twice. When it comes from anywhere else, such as an earlier version, nobody has read it yet.
    const fresh = !plan.given && !plan.copy ? [] : change.files.flatMap(({ path, before }) => (before === null ? /(?:^|\/)((?:workers|skills)\/(?:@[^/]+\/)?[^/]+)\//.exec(path)?.[1] ?? [] : []))
    // A project that nothing could be done with until now is one thing that is new, and not each line about its computer. What needs a yes is said below.
    const begun = tried.differences.flatMap(({ key, says: [line = ""] }) => (key.endsWith("/image") && line.startsWith("adds ") ? key.slice(0, -"/image".length) : []))
    // The computer of a worker is named for whoever does a step, so it goes when the step is given to somebody else. That is said already.
    // What somebody has to say yes to stands below in better words, with what it risks.
    const said = (key: string, lines: string[]): boolean => asks.some(ask => ask.key === key) || [...fresh, ...begun].some(part => key === part || key.startsWith(`${part}/`)) || (/^workers\/.*\/runner$/.test(key) && lines.every(line => line.endsWith(" becomes nothing")))
    const news = ({ key, says }: Tried["told"][number]): { name: string; says: string[] }[] => { const name = nameOf(key); return said(key, says) || told.includes(`${name}: `) ? [] : [{ name, says }] }
    // What agents are told is never cut, and stands before the rest. An update of what the factory builds on has shown the lines of its files already.
    const words = [...tried.told.filter(({ says }) => !says.every(line => own.includes(`  ${line}`))), ...tried.differences.filter(({ key }) => TOLD.test(key) && !tried.told.some(item => item.key === key))].flatMap(news)
    const more = tried.differences.filter(({ key }) => !TOLD.test(key)).flatMap(news), left = more.length - MOST_ELSE
    const says = [
      ...own, ...words.flatMap(({ name, says }) => (says.length === 1 ? [`${name}: ${says[0]}`] : [`${name}:`, ...says.map(line => `  ${line}`)])), ...begun.map(project => `Work on ${basename(project)} can begin with it.`), ...more.slice(0, MOST_ELSE).flatMap(({ name, says }) => (says.length === 1 ? [`${name}: ${says[0]}`] : [`${name}:`, ...says.slice(0, 6).map(line => `  ${line}`), ...(says.length > 6 ? [`  and ${says.length - 6} more lines, which the files show`] : [])])),
      ...(left > 0 ? [`${left} more settings are different because of it. The files show them.`] : []),
      ...sayAsks(asks), ...(others.length ? [`${others.length === 1 ? "Another project has" : `${others.length} other projects have`} the same factory, so it counts there too.`] : []),
      ...(change.files.length ? ["It is one version of the factory, and can be taken back."] : []),
    ]
    const why = asks.length ? "A protection becomes weaker, or something reaches further." : (!plan.copy && tells(where, change)) || tried.told.length || tried.differences.some(({ key }) => TOLD.test(key)) ? "It is about what agents are told." : plan.why ?? (others.length && at.caller.kind === "program" && at.caller.program.grant.projects !== null ? "Other projects have the same factory." : null)
    return { ...plan, change: { ...change, says: own }, tried, says, why }
  }
  /** Other projects that are made of the same files. */
  const elsewhere = (id: Id, at: CallAt): Id[] => { const tree = projects.row(id).tree, given = at.caller.kind === "program" ? at.caller.program.grant.projects : null; return projects.rows().filter(row => row.id !== id && row.tree === tree && row.archived === null && !given?.includes(row.id)).map(row => row.id) }
  const isNothing = ({ change, choice, name }: Plan): boolean => !change.files.length && !choice && !name
  const mark = ({ says }: Weighed): string => versionOf(says)

  /** Whose yes this has. Null: nobody's, and what needs one waits for it. */
  function yesTo(it: Weighed, at: CallAt): Principal | null {
    if (at.ask) {
      if (asked.get(at.ask) !== mark(it)) no("changed", "The factory is not as it was when this was shown. Look at it again.")
      return at.yes ? person(at.yes) : at.caller.kind === "person" ? person(at.caller.person) : null
    }
    if (it.why === null) return null
    if (at.caller.kind !== "person") return at.again ? null : no("person-only", `Only a person decides this. ${it.why}`)
    if (at.caller.person.role !== "owner") no("role", `Only an owner decides this. ${it.why}`)
    return read.get(at) === mark(it) ? person(at.caller.person) : null
  }

  const editFrom = (where: Where, it: Weighed, done: { needsYes: boolean; written: boolean }): Edit => ({ ...editOf(where, { ...it.change, says: it.says }, done), ...(it.tried.asks.length ? { asks: sayAsks(it.tried.asks) } : {}) })

  return function way<I extends { project?: Id | undefined }>(way: Way<I>): Shaping<I> {
    return {
      async run(input, at) {
        const id = one(projects, input.project), where = whereOf(id)
        if (at.options.try) return editFrom(where, await weighed(way, where, input, at, id), { needsYes: false, written: false })
        const done: { edit: Edit | null } = { edit: null }
        const { state }: Resolution = await projects.shape(id, async where => {
          const it = await weighed(way, where, input, at, id)
          // How it was is read here, because after the writing it is gone.
          done.edit = editFrom(where, it, { needsYes: false, written: !isNothing(it) })
          if (isNothing(it)) return null
          const by = yesTo(it, at), { change, choice, name } = it
          return { change, message: way.message(input), ...(choice && { choice }), ...(name && { name }), yes: by && it.tried.asks.length ? { by, asks: it.tried.asks } : null }
        })
        if (at.ask) asked.delete(at.ask)
        return { ...done.edit!, needsYes: done.edit!.written && state === "waiting" }
      },
      async would(input, at) {
        const id = one(projects, input.project), where = whereOf(id), it = await weighed(way, where, input, at, id), possible = !isNothing(it)
        if (at.ask) { asked.set(at.ask, mark(it)); if (asked.size > MOST_ASKS) asked.delete(asked.keys().next().value!) }
        return { would: it.says, possible, costs: null, files: editOf(where, it.change, { needsYes: false, written: false }).files.map(({ path, diff }) => ({ path, diff })), ...(possible ? {} : { why: it.says.join(" ") || "Nothing would be different." }) }
      },
      async decides(input, at) {
        const id = one(projects, input.project), it = await weighed(way, whereOf(id), input, at, id)
        if (it.why !== null) read.set(at, mark(it))
        return isNothing(it) ? null : it.why
      },
    }
  }
}

const nameOf = (key: string): string => { const setting = settingOf(key), [, skill] = /^skills\/(?:@[^/]+\/)?(.+)\/text$/.exec(key) ?? []; return skill ? `What this skill says (${skill})` : setting ? titled(setting, key) : key }

// ── What agents are told ─────────────────────────────────────────────────────

const TOLD = /(^|\/)(instructions|prompt|voices)$|^(manner|description)$|^skills\//
/** The words of a worker, a skill or a step, also of one that nobody uses yet: once it is used, nobody asks about its words again. */
function tells(where: Where, { files }: Change): boolean {
  const root = basename(where.tree) === ".daychain" ? dirname(where.tree) : where.tree, now = (path: string): string => { try { return readFileSync(join(root, path), "utf8") } catch { return "" } }
  return files.some(({ path, content, before }) => /(^|\/)(workers|skills|stages|scorers|automations)\/.*\.md$/.test(path) && words(typeof content === "string" ? content : "") !== words(before === null ? "" : now(path)))
}
/** All of a file but which model it is for, what it builds on and what the agents are called. What cannot be read counts as words. */
function words(text: string): string {
  const head = /^---[ \t]*\n([\s\S]*?\n)---[ \t]*(?:\n|$)/.exec(text)
  try {
    const { extends: _, harness: _h, model: _m, "x-daychain": own, ...rest } = ((head && Bun.YAML.parse(head[1]!)) ?? {}) as Record<string, unknown>, { ladder: _l, names: _n, ...more } = (own ?? {}) as Record<string, unknown>
    return JSON.stringify([rest, more, text.slice(head?.[0].length ?? 0).trim()])
  } catch { return text }
}
