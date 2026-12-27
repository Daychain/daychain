// What the page Work reads, from all factories at once. It reads on by itself up to a limit. Beyond that it says that there
// is more, and a word or a state brings it.

import { useEffect, useMemo } from "react"
import { callsOf, type Got, type Input, type Listed, type ListName } from "../calls"
import type { Factory } from "../factory"
import { troubles, useAble, useManyLists, usePlaces, useTeam, workOf, type Goals, type Places } from "../goals"
import { entryOfGoal, entryOfTask, type Entry, type GroupId } from "./entries"

const PART = 200
/** So many of one project at most. Nobody reads more in a list, and each change reads them again. */
const ENOUGH = 1_000

export type Lines = Pick<Goals, "loading" | "failed"> & {
  entries: Entry[]
  /** There are more than were read. */
  more: boolean
}

/** Reads on in every list that has more, one part at a time. */
function useOn<N extends ListName>(name: N, asks: readonly { factory: Factory; input: Input<N> }[], lists: readonly Got<Listed<unknown>>[]): void {
  useEffect(() => {
    lists.forEach((list, i) => {
      const ask = asks[i]
      if (ask && list.is === "there" && list.data.more && list.data.items.length < ENOUGH) callsOf(ask.factory).reads.more(name, ask.input)
    })
  }, [name, asks, lists])
}

const told = (places: Places, lists: readonly Got<Listed<unknown>>[]) => ({
  loading: lists.some(({ is }) => is === "loading"),
  failed: troubles(places, lists),
  more: lists.some(({ data }) => data?.more),
})

/** Every goal, also those that are over. */
export function useGoalLines(on: boolean): Lines {
  const all = useAble(usePlaces(), "goals.list")
  const places = useMemo(() => (on ? all : []), [on, all])
  const asks = useMemo(() => places.map(({ factory, project }) => ({ factory, input: { project: project.id, limit: PART } })), [places])
  const lists = useManyLists("goals.list", asks)
  useOn("goals.list", asks, lists)
  const team = useTeam(places)
  return useMemo(() => ({ ...told(places, lists), entries: places.flatMap((place, i) => (lists[i]?.data?.items ?? []).map((goal) => entryOfGoal(workOf(place, goal, team[i])))) }), [places, lists, team])
}

const OPEN = ["todo", "in_progress", "in_review"] as const
const OF: Partial<Record<GroupId, readonly ("todo" | "in_progress" | "in_review" | "done" | "canceled")[]>> = { done: ["done"], canceled: ["canceled"] }

/**
 * Every task. The open ones are read by themselves, and what is over with them only when somebody asks for it, because that
 * is nearly all of a factory that is a year old. `find` is looked for by the factory, so it also finds what was not read.
 */
export function useTaskLines(on: boolean, { find, state, over }: { find: string; state: GroupId | null; over: boolean }): Lines {
  const all = useAble(usePlaces(), "tasks.list")
  const places = useMemo(() => (on ? all : []), [on, all])
  const status = state ? (OF[state] ?? OPEN) : over || find ? null : OPEN
  const key = status?.join() ?? ""
  const asks = useMemo(() => places.map(({ factory, project }) => ({ factory, input: { project: project.id, limit: PART, ...(status ? { status: [...status] } : {}), ...(find ? { find } : {}) } })), [places, key, find])
  const lists = useManyLists("tasks.list", asks)
  useOn("tasks.list", asks, lists)
  const team = useTeam(places)
  return useMemo(() => {
    const entries = places.flatMap((place, i) => {
      const items = lists[i]?.data?.items ?? []
      const names = new Map(items.map(({ id, title }) => [id, `“${title}”`]))
      return items.map((task) => entryOfTask(place, task, team[i]?.agents ?? [], names))
    })
    return { ...told(places, lists), entries }
  }, [places, lists, team])
}
