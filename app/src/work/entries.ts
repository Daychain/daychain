// The page Work as plain data: what is in the list, which of it a filter leaves, in which order and in which groups. A goal
// and a task are the same kind of line here, so both lists, the board and the bar for several of them are made once.

import type { Place, Work } from "../goals"
import { facesOf, markOf, provenIn, saysOf } from "../home/order"
import { atIt } from "../goal/steps"
import { standsTask, type Names } from "../goal/words"
import type { Item } from "../calls"
import { STATES, type State } from "../states"
import type { Who } from "../ui/Faces"
import { provenOf } from "../words"

export type Task = Item<"tasks.list">

export type Entry = Place & {
  /** One of a kind among all factories. */
  key: string
  id: string
  title: string
  /** What happens in it now, in a sentence. */
  says: string
  state: State
  who: readonly Who[]
  /** Everything a word can be found in, in small letters. */
  words: string
  /** When it was said, or when it last changed. */
  at: number
  /** Which goal it belongs to, or is. Null: a task of no goal. */
  goal: string | null
  work?: Work
  task?: Task
}

const FINISHED: Partial<Record<Work["goal"]["state"], string>> = {
  done: "Finished. Everything you agreed with was tried.",
  canceled: "Put aside. What was in the project already stays there.",
}
/** A goal with exceptions is wrong only when a point was tried and does not hold. */
function saysWithExceptions({ goal: { points } }: Work): string {
  if (points?.wrong) return "Finished. Not everything in it is right."
  return points ? `Finished. ${provenOf(points.proven, points.all)}.` : "Finished. Not every point could be proven."
}
/** What stands below the title of a goal in a list, also when it is over. */
export const saysOfGoal = (work: Work): string => (work.goal.state === "done_with_exceptions" ? saysWithExceptions(work) : (FINISHED[work.goal.state] ?? saysOf(work)))

/** "3 of 6 proven", once something was agreed. */
export function sayProven(work: Work): string {
  const points = provenIn(work)
  return points ? provenOf(points.proven, points.all) : ""
}

const wordsIn = (...all: string[]): string => all.join(" ").toLowerCase()
const keyOf = ({ factory, project }: Place, id: string): string => `${factory.id}/${project.id}/${id}`

export function entryOfGoal(work: Work): Entry {
  const { factory, project, goal, tasks } = work
  const says = saysOfGoal(work)
  return { factory, project, key: keyOf(work, goal.id), id: goal.id, title: goal.title, says, state: markOf(work), who: facesOf(work), words: wordsIn(goal.title, goal.text, goal.id, ...tasks.map(({ title }) => title)), at: goal.created, goal: goal.id, work }
}

/** `names` are the titles of the other tasks, so that it says "After “The search field”" and not an id. */
export function entryOfTask(place: Place, task: Task, agents: Work["agents"], names: Names): Entry {
  const busy = atIt(task, agents)
  const { state, says } = standsTask(task, names, busy?.name ?? null, true)
  const who = task.agents.flatMap((id) => agents.find((agent) => agent.id === id) ?? []).map(({ id, name }) => ({ id, name }))
  return { factory: place.factory, project: place.project, key: keyOf(place, task.id), id: task.id, title: task.title, says, state, who, words: wordsIn(task.title, task.id, says, ...who.map(({ name }) => name)), at: task.updated, goal: task.goal, task }
}

// ── What shows ───────────────────────────────────────────────────────────────

export type GroupId = "waiting" | "stuck" | "wrong" | "working" | "in_review" | "todo" | "paused" | "done" | "canceled"
/** In the order in which somebody wants to know it. */
export const GROUPS: readonly { id: GroupId; title: string; of: readonly State[] }[] = [
  { id: "waiting", title: STATES.waiting.word, of: ["waiting"] },
  { id: "stuck", title: STATES.stuck.word, of: ["stuck"] },
  { id: "wrong", title: STATES.wrong.word, of: ["wrong"] },
  { id: "working", title: STATES.in_progress.word, of: ["working", "in_progress"] },
  { id: "in_review", title: STATES.in_review.word, of: ["in_review"] },
  { id: "todo", title: STATES.todo.word, of: ["todo", "blocked"] },
  { id: "paused", title: STATES.paused.word, of: ["paused"] },
  { id: "done", title: "Finished", of: ["unproven", "done"] },
  { id: "canceled", title: STATES.canceled.word, of: ["canceled"] },
]
const RANK = new Map(GROUPS.flatMap(({ of }, i) => of.map((state) => [state, i] as const)))
export const groupOf = ({ state }: Entry): GroupId => GROUPS[RANK.get(state) ?? 0]!.id

export const SORTS = { state: "state", new: "newest", name: "name", people: "people" } as const
export type Sort = keyof typeof SORTS
export type By = "state" | "place" | "one"
export type View = "list" | "board"

/** What somebody chose to see. All of it is kept, also under a name of its own. */
export type Shown = {
  words: string
  state: GroupId | null
  /** A factory, or a project in it: `placeKey`. */
  place: string | null
  /** Who works at it, by name: the same name is the same colleague for a person. */
  who: string | null
  sort: Sort
  by: By
}
export const ALL: Shown = { words: "", state: null, place: null, who: null, sort: "state", by: "state" }
const text = (value: unknown): boolean => value === null || typeof value === "string"
/** What is kept can be from an older version of the app. */
export function isShown(value: unknown): value is Shown {
  const it = value as Shown
  return !!it && typeof it === "object" && typeof it.words === "string" && text(it.place) && text(it.who) && (it.state === null || GROUPS.some(({ id }) => id === it.state)) && it.sort in SORTS && ["state", "place", "one"].includes(it.by)
}
/** Something is left out of the list. The order and the groups leave nothing out. */
export const isFiltered = ({ words, state, place, who }: Shown): boolean => !!(words.trim() || state || place || who)

export const placeKey = (factory: string, project?: string): string => (project === undefined ? factory : `${factory}/${project}`)
const isAt = ({ factory, project }: Entry, place: string): boolean => place === placeKey(factory.id) || place === placeKey(factory.id, project.id)

export function filtered(entries: readonly Entry[], { words, state, place, who }: Shown): Entry[] {
  const asked = words.toLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter((entry) => (!state || groupOf(entry) === state) && (!place || isAt(entry, place)) && (!who || entry.who.some(({ name }) => name === who)) && asked.every((word) => entry.words.includes(word)))
}

export function sorted(entries: readonly Entry[], sort: Sort): Entry[] {
  const newest = (a: Entry, b: Entry): number => b.at - a.at || a.key.localeCompare(b.key)
  const by: Record<Sort, (a: Entry, b: Entry) => number> = {
    state: (a, b) => RANK.get(a.state)! - RANK.get(b.state)! || newest(a, b),
    new: newest,
    name: (a, b) => a.title.localeCompare(b.title) || newest(a, b),
    people: (a, b) => b.who.length - a.who.length || newest(a, b),
  }
  return [...entries].sort(by[sort])
}

export type Grouped = { id: string; title: string; state?: State; entries: Entry[] }
/** The groups that have something in them. `sayAt` names a place as it is named everywhere. */
export function grouped(entries: readonly Entry[], by: By, sayAt: (place: Place) => string, all: string): Grouped[] {
  if (!entries.length) return []
  if (by === "one") return [{ id: "all", title: all, entries: [...entries] }]
  if (by === "state") return GROUPS.map(({ id, title, of }) => ({ id, title, state: of[0]!, entries: entries.filter((entry) => groupOf(entry) === id) })).filter((group) => group.entries.length)
  const places = new Map<string, Grouped>()
  for (const entry of entries) {
    const id = placeKey(entry.factory.id, entry.project.id)
    const group = places.get(id) ?? { id, title: sayAt(entry), entries: [] }
    group.entries.push(entry)
    places.set(id, group)
  }
  return [...places.values()].sort((a, b) => a.title.localeCompare(b.title))
}

/** A list for a mail or a paper: the title, how it is, and what happens in it. */
export const asText = (entries: readonly Entry[]): string =>
  entries.map(({ title, state, says, work }) => [`${title}: ${STATES[state].word.toLowerCase()}`, work ? sayProven(work) : "", says].filter(Boolean).join(". ").replace(/\.\./g, ".")).join("\n")
