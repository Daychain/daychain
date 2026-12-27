// What the box for everything finds, and in which order. Pure: it takes what the factories told us and gives a list.
//
// Each thing becomes one entry, which is kept as long as the thing itself is the same object. So with thousands of tasks
// a live event makes one new entry, and a key press only has to look through words that are ready.

import type { TablerIcon } from "../ui/Icon"
import type { Agent, Attention, ChatSession, Id, Task, Workstream } from "@protocol"
import type { Item } from "../calls"
import type { Factory } from "../factory"
import { isOver, type State, stateOfAgent, stateOfTask, stateOfWorkstream } from "../states"
import type { WorkstreamData } from "../state"
import { workOf } from "../goal/words"
import { markOf, type Work } from "../goals"
import { goalPart, tabId } from "../tabs"
import type { Thing } from "../ask/waiting"

export type Kind = "do" | "goal" | "task" | "agent" | "change" | "waiting" | "chat" | "setting" | "workstream" | "factory" | "page" | "text"

/** A sign at the start narrows the search to one kind. */
export const SIGNS: { sign: string; kind: Kind; name: string }[] = [
  { sign: ">", kind: "do", name: "Do" },
  { sign: "!", kind: "waiting", name: "Waits for you" },
  { sign: "*", kind: "goal", name: "Goals" },
  { sign: "#", kind: "task", name: "Tasks" },
  { sign: "@", kind: "agent", name: "Colleagues" },
  { sign: "+", kind: "change", name: "Changes" },
  { sign: "~", kind: "chat", name: "Talks" },
  { sign: ",", kind: "setting", name: "Settings" },
]

export type Entry = {
  key: string
  kind: Kind
  name: string
  /** A short name in mono: a task's id. */
  code?: string
  /** Quiet words after the name. */
  note?: string
  /** Where it is, in words. */
  where?: string
  at?: number
  state?: State
  /** Finished work, which stands under what is open. */
  done?: true
  /** Everything it is found by, in small letters. */
  words: string
  /** A key that does the same. */
  hint?: string
  /** What it opens, when it opens something. */
  open?: { factory: Factory; ws: Id | null; id: string }
  run?: () => void
  /** What it is drawn with, when its kind alone says too little. */
  Icon?: TablerIcon
  /** Something that waits for you, as Home shows it. */
  thing?: Thing
}

const small = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" ").toLowerCase()
/** What a colleague is there for, in words. A kind that nobody knows yet says it itself. */
const jobOf = (role: string): string => (workOf(role) || role).replace(/^./, (letter) => letter.toUpperCase())
/** An id as people type it: without its dashes and dots. */
const bare = (text: string) => text.toLowerCase().replace(/[-._]/g, "")

// ── Entries, one per thing ───────────────────────────────────────────────────

const kept = new WeakMap<object, { where: string; entries: Entry[] }>()
function once(thing: object, where: string, make: () => Entry[]): Entry[] {
  const known = kept.get(thing)
  if (known?.where === where) return known.entries
  const entries = make()
  kept.set(thing, { where, entries })
  return entries
}

const ofTask = (factory: Factory, where: string, task: Task): Entry[] =>
  once(task, where, () => {
    const done = task.status === "done" || task.status === "canceled"
    const base = { name: task.title, code: task.id, where, at: task.updated, words: small(task.id, bare(task.id), task.title, where, ...task.agents), ...(done ? { done: true as const } : {}) }
    const one: Entry = { ...base, key: `${factory.id}/${task.workstream}/task/${task.id}`, kind: "task", state: stateOfTask(task), open: { factory, ws: task.workstream, id: tabId("goal-task", task.id) } }
    if (task.status !== "in_review" && task.status !== "done") return [one]
    return [one, { ...base, key: `${factory.id}/${task.workstream}/change/${task.id}`, kind: "change", note: "Change", state: stateOfTask(task), open: { factory, ws: task.workstream, id: tabId("review", task.id) } }]
  })

const ofAgent = (factory: Factory, where: string, agent: Agent): Entry[] =>
  once(agent, where, () => [
    { key: `${factory.id}/${agent.workstream}/agent/${agent.id}`, kind: "agent", name: agent.name, note: jobOf(agent.role), where, at: agent.since, state: stateOfAgent(agent), words: small(agent.name, agent.id, agent.role, jobOf(agent.role), where), open: { factory, ws: agent.workstream, id: tabId("colleague", agent.id) } },
  ])

const ofChat = (factory: Factory, where: string, chat: ChatSession): Entry[] =>
  once(chat, where, () => [
    { key: `${factory.id}/${chat.workstream}/chat/${chat.id}`, kind: "chat", name: chat.title || "A talk without a name", where, at: chat.updated, words: small(chat.title, where), open: { factory, ws: chat.workstream, id: `foreman:${chat.id}` } },
  ])

const ofWaiting = (factory: Factory, where: string, item: Attention): Entry[] =>
  once(item, where, () =>
    item.resolved !== null
      ? []
      : [{ key: `${factory.id}/${item.workstream}/waiting/${item.id}`, kind: "waiting", name: item.title, code: item.task ?? undefined, where, at: item.opened, state: "waiting", words: small(item.title, item.task ?? "", where), open: { factory, ws: null, id: "home" } }],
  )

const lists = new WeakMap<object, { where: string; entries: Entry[] }>()
/** The entries of one list. The same list gives the same entries without looking at its things again. */
function ofList<T extends object>(list: readonly T[], where: string, make: (thing: T) => Entry[]): Entry[] {
  const known = lists.get(list)
  if (known?.where === where) return known.entries
  const entries = list.flatMap(make)
  lists.set(list, { where, entries })
  return entries
}

/** Every thing of one factory. `several` when there are more of them: then each says which one it is in. */
export function thingsOf(factory: Factory, workstreams: readonly Workstream[], data: Readonly<Record<Id, WorkstreamData>>, name: string, several: boolean): Entry[][] {
  const parts: Entry[][] = [
    workstreams.flatMap((ws) =>
      once(ws, name, () => [
        { key: `${factory.id}/${ws.id}`, kind: "workstream", name: ws.name, note: ws.reason, where: several ? name : "Project", at: ws.synced, state: stateOfWorkstream(ws), words: small(ws.name, ws.id, "project", several ? name : ""), open: { factory, ws: ws.id, id: "" } },
      ]),
    ),
  ]
  for (const ws of workstreams) {
    const own = Object.hasOwn(data, ws.id) ? data[ws.id] : undefined
    if (!own) continue
    const where = several ? `${ws.name}, ${name}` : ws.name
    parts.push(
      ofList(own.attention, where, (item) => ofWaiting(factory, where, item)),
      ofList(own.tasks, where, (task) => ofTask(factory, where, task)),
      ofList(own.agents, where, (agent) => ofAgent(factory, where, agent)),
      ofList(own.sessions, where, (chat) => ofChat(factory, where, chat)),
    )
  }
  return parts
}

/** The colleagues as `agents.list` names them. The record of before made names up by seat, which nobody has. */
export const ofColleagues = (teams: readonly { factory: Factory; project: Id; where: string; agents: readonly Colleague[] }[]): Entry[] =>
  teams.flatMap(({ factory, project, where, agents }) =>
    agents.map((agent): Entry => ({ key: `${factory.id}/${project}/agent/${agent.id}`, kind: "agent", name: agent.name, note: jobOf(agent.role), where, at: agent.since, state: agent.state, words: small(agent.name, agent.id, agent.role, jobOf(agent.role), where), open: { factory, ws: project, id: tabId("colleague", agent.id) } })),
  )

type Colleague = Pick<Item<"agents.list">, "id" | "name" | "role" | "state" | "since">

/** What waits for you, as Home shows it: a press leads there, where it can be answered. */
export const ofThings = (things: readonly Thing[], lineOf: (thing: Thing) => { title: string; says: string }): Entry[] =>
  things.map((thing) => {
    const { title, says } = lineOf(thing)
    return { key: `${thing.key}/waits`, kind: "waiting", name: title, note: says, at: thing.since ?? undefined, state: "waiting", words: small(title, says, "waits for you question"), open: { factory: thing.factory, ws: null, id: "home" }, thing }
  })

/** The goals of every place. They come from the newer calls, so not every factory has them. */
export const ofGoals = (works: readonly Work[], sayAt: (work: Work) => string): Entry[] => {
  const type = goalPart("result")
  if (!type) return []
  return works.map((work) => {
    const { factory, project, goal } = work
    const where = sayAt(work)
    const over = isOver(goal)
    return { key: `${factory.id}/${project.id}/goal/${goal.id}`, kind: "goal", name: goal.title, where, at: goal.updated, state: markOf(work), words: small(goal.title, goal.text, where), open: { factory, ws: project.id, id: tabId(type.kind, goal.id) }, ...(over ? { done: true as const } : {}) }
  })
}

// ── Looking ──────────────────────────────────────────────────────────────────

export const LIMIT = 50

/** What was typed: a sign, if it begins with one, and the words. */
export function readQuery(text: string): { kind: Kind | null; words: string[]; text: string } {
  const sign = SIGNS.find((each) => text.startsWith(each.sign))
  const rest = (sign ? text.slice(1) : text).trim()
  return { kind: sign?.kind ?? null, words: rest.toLowerCase().split(/\s+/).filter(Boolean), text: rest }
}

const FIRST: Partial<Record<Kind, number>> = { waiting: 0, workstream: 1, factory: 1, page: 1, goal: 1, do: 2, setting: 3 }

/** How well an entry fits: smaller is better, and a hundred is not at all. */
function fit(entry: Entry, words: readonly string[]): number {
  for (const word of words) if (!entry.words.includes(word) && !(entry.code && /\d/.test(word) && entry.words.includes(bare(word)))) return 100
  const [first] = words
  if (!first) return 5
  const name = entry.name.toLowerCase()
  const whole = words.join(" ")
  const code = entry.code === undefined ? null : bare(entry.code)
  if (code === bare(whole) || name === whole) return 0
  if (code?.startsWith(bare(first))) return 1
  if (name.startsWith(whole)) return 1
  if (name.includes(` ${first}`) || name.startsWith(first)) return 2
  if (name.includes(first)) return 3
  return 4
}

/** Whether a word begins with what was typed, but for one letter that is wrong, missing, too many, or in the wrong place. */
export function nearly(typed: string, word: string): boolean {
  let i = 0
  while (i < typed.length && typed[i] === word[i]) i++
  if (i === typed.length) return true
  // The first letter is right, or it is another word.
  if (!i) return false
  const goesOn = (from: number, at: number) => word.startsWith(typed.slice(from), at)
  return goesOn(i + 1, i + 1) || goesOn(i, i + 1) || goesOn(i + 1, i) || (typed[i] === word[i + 1] && typed[i + 1] === word[i] && goesOn(i + 2, i + 2))
}
const split = new WeakMap<Entry, string[]>()
const wordsOf = (entry: Entry): string[] => {
  const known = split.get(entry) ?? entry.words.split(/[^\p{L}\p{N}]+/u)
  split.set(entry, known)
  return known
}
/** The same for a person who mistyped. A short word has to be right: nearly every other one is close to it. */
const fitNearly = (entry: Entry, words: readonly string[]): number =>
  words.every((word) => entry.words.includes(word) || (word.length >= 4 && wordsOf(entry).some((each) => nearly(word, each)))) ? 1 : 100

/** Where the person is. What is there comes before what is elsewhere. */
export type From = { factory: string; ws: Id | null }

/** How far away something is: in this project, in this factory, in another one. What the app does itself is always here. */
function distance({ kind, open }: Entry, from: From | null): number {
  if (!from || !open) return 0
  if (open.factory.id !== from.factory) return 2
  return kind === "workstream" || open.ws === null || open.ws === from.ws ? 0 : 1
}

/**
 * The best entries for what was typed, best first. Among equals: what is where you are, what is still open, what you
 * opened lately, the kinds that are few, and what changed last. `recent` gives the place of an entry among the things
 * you opened, the latest is 0. The change of a task is found with its task, and by itself only under its own sign.
 */
export function search(parts: readonly (readonly Entry[])[], kind: Kind | null, words: readonly string[], recent: ReadonlyMap<string, number>, limit = LIMIT, from: From | null = null, close = false): Entry[] {
  // Only the best are kept, in order: one letter fits thousands of things, and sorting all of them takes a whole frame.
  const best: Found[] = []
  for (const part of parts) {
    for (const entry of part) {
      if (kind ? entry.kind !== kind : entry.kind === "change") continue
      const rank = close ? fitNearly(entry, words) : fit(entry, words)
      const worst = best.length === limit ? best[limit - 1] : undefined
      if (rank >= 100 || (worst && rank > worst.rank)) continue
      const found = { entry, rank, away: distance(entry, from), last: recent.get(entry.key) ?? 1000, first: FIRST[entry.kind] ?? 4 }
      if (worst && order(found, worst) >= 0) continue
      let [low, high] = [0, best.length]
      while (low < high) {
        const middle = (low + high) >> 1
        if (order(found, best[middle]!) < 0) high = middle
        else low = middle + 1
      }
      best.splice(low, 0, found)
      if (best.length > limit) best.pop()
    }
  }
  return best.map((each) => each.entry)
}

type Found = { entry: Entry; rank: number; away: number; last: number; first: number }
const order = (a: Found, b: Found) => a.rank - b.rank || a.away - b.away || Number(!!a.entry.done) - Number(!!b.entry.done) || a.last - b.last || a.first - b.first || (b.entry.at ?? 0) - (a.entry.at ?? 0)
