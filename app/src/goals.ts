// The goals of one factory or of all of them, with what is known of the work in each. The column, the phone and the page
// Work read them here. The sentence, the mark and the faces of a goal are made in home/order.ts, so they say the same
// everywhere. The questions are written as Home writes them: then both share one answer.

import { useCallback, useMemo, useRef, useSyncExternalStore } from "react"
import { callsOf, type Input, type Item, type Listed, type ListName, type Got, type Name, type Problem } from "./calls"
import type { Factory } from "./factory"
import { lacks } from "./foryou/lists"
import { useMany } from "./home/many"
import { markOf, type Place, type Work } from "./home/order"
import { placesOf, useSeen } from "./home/places"
import { createStore, useStore } from "./store"
import { onElsewhere, readJson, writePref } from "./prefs"
import type { State } from "./states"

export type { Place, Work }
export { markOf }
export type Places = ReturnType<typeof placesOf>

/** Every project of every factory, or of one. */
export function usePlaces(only?: Factory): Places {
  const { seen } = useSeen()
  return useMemo(() => placesOf(only ? seen.filter(({ factory }) => factory === only) : seen), [seen, only])
}

/**
 * Those that know such a thing at all. The others are not asked, so that what a project does not have never looks like a
 * failure. One that does not answer now is asked all the same: it says nothing of what it can, and that is a failure.
 */
export function useAble(places: Places, name: Name): Places {
  return useMemo(() => places.filter(({ project }) => project.state === "unreachable" || project.can.includes(name)), [places, name])
}

const LIVE = ["draft", "contract", "planned", "running", "validating", "paused"] as const
const OVER = ["done", "done_with_exceptions"] as const
const OPEN = ["todo", "in_progress", "in_review"] as const

/** The same list of several projects at once, each with everything of it that was asked for. `more` brings the next part of all that have one. */
export function useManyLists<N extends ListName>(name: N, asks: readonly { factory: Factory; input: Input<N> }[]): readonly Got<Listed<Item<N>>>[] {
  const key = JSON.stringify(asks.map(({ factory, input }) => [factory.id, input]))
  const asked = useMemo(() => asks, [key])
  const last = useRef<readonly Got<Listed<Item<N>>>[]>([])
  const subscribe = useCallback(
    (view: () => void) => {
      const stops = asked.map(({ factory, input }) => callsOf(factory).reads.watchList(name, input, view))
      return () => stops.forEach((stop) => stop())
    },
    [name, asked],
  )
  return useSyncExternalStore(subscribe, () => {
    const now = asked.map(({ factory, input }) => callsOf(factory).reads.getList(name, input))
    if (now.length !== last.current.length || now.some((got, i) => got !== last.current[i])) last.current = now
    return last.current
  })
}

export type Goals = {
  works: Work[]
  /** Not every project has said yet which goals it has. */
  loading: boolean
  /** The projects whose goals could not be read, and why. Their goals of before are still in `works`. */
  failed: { place: Place & { name: string }; why: Problem; old: boolean; at: number | null }[]
  /** There are finished goals that are not in here. */
  more: boolean
}

/** The goals of these projects: all that are on their way, and the last twenty that are finished. */
export function useGoals(all: Places): Goals {
  const places = useAble(all, "goals.list")
  const of = <T extends object>(more: T) => places.map(({ factory, project }) => ({ factory, input: { project: project.id, ...more } }))
  const live = useMany("goals.list", of({ state: [...LIVE], limit: 200 }))
  const over = useMany("goals.list", of({ state: [...OVER], limit: 20 }))
  const team = useTeam(places)
  return useMemo(() => {
    const lists = [live, over]
    return {
      works: places.flatMap((place, i) => lists.flatMap((list) => list[i]?.data?.items ?? []).map((goal) => workOf(place, goal, team[i]))),
      loading: lists.some((list) => list.some(({ is }) => is === "loading")),
      failed: troubles(places, live),
      more: lists.some((list) => list.some(({ data }) => data?.next)),
    }
  }, [places, live, over, team])
}

type Team = { tasks: Map<string, Work["tasks"][number][]>; agents: Work["agents"] }
/** Who works in each project, and at which tasks: a goal alone does not say it. */
export function useTeam(places: Places): Team[] {
  const of = <T extends object>(more: T) => places.map(({ factory, project }) => ({ factory, input: { project: project.id, ...more } }))
  const tasks = useMany("tasks.list", of({ status: [...OPEN], limit: 200 }))
  const agents = useMany("agents.list", of({ limit: 200 }))
  return useMemo(
    () =>
      places.map((_, i) => {
        const byGoal: Team["tasks"] = new Map()
        for (const task of tasks[i]?.data?.items ?? []) if (task.goal) byGoal.set(task.goal, [...(byGoal.get(task.goal) ?? []), task])
        return { tasks: byGoal, agents: agents[i]?.data?.items ?? [] }
      }),
    [places, tasks, agents],
  )
}

const NONE: never[] = []
export const workOf = ({ factory, project }: Place, goal: Work["goal"], team: Team | undefined): Work => ({ factory, project, goal, tasks: team?.tasks.get(goal.id) ?? NONE, agents: team?.agents ?? NONE, picture: null })

export function troubles(places: Places, lists: readonly Got<unknown>[]): Goals["failed"] {
  return places.flatMap((place, i): Goals["failed"] => {
    const got = lists[i]
    // A project is asked also while nobody knows what it can. That it cannot have goals is an answer.
    if (got && lacks(got)) return []
    return got?.is === "failed" ? [{ place, why: got.why, old: false, at: null }] : got?.is === "old" ? [{ place, why: got.why, old: true, at: got.at }] : []
  })
}

// ── What is proven ───────────────────────────────────────────────────────────

const PARTS = ["contract.assertions", "validation.verdicts"]
/** As many goals as one call may ask for. */
const TOGETHER = 25
type Picture = NonNullable<Work["picture"]>

/**
 * The same goals, with what was agreed and what is proven of it. For the rows that show and no more, because each has to be
 * read. No event tells of it, so it follows after half a minute. What was known stays there while it is read again.
 */
export function usePictures(works: readonly Work[]): Work[] {
  const key = works.map(pinKey).join()
  const asks = useMemo(() => {
    const parts: { factory: Factory; works: Work[]; input: Input<"calls.read"> }[] = []
    for (const factory of new Set(works.map((work) => work.factory))) {
      const own = works.filter((work) => work.factory === factory)
      for (let at = 0; at < own.length; at += TOGETHER) {
        const some = own.slice(at, at + TOGETHER)
        parts.push({ factory, works: some, input: { steps: some.map(({ project, goal }, i) => ({ as: `g${i}`, call: "goals.get" as const, input: { project: project.id, goal: goal.id }, keep: PARTS })) } })
      }
    }
    return parts
  }, [key])
  const answers = useMany("calls.read", asks)
  const known = useRef(new Map<string, Picture>())
  return useMemo(() => {
    answers.forEach((answer, i) => {
      for (const { as, ok, data } of answer.data?.results ?? []) {
        const work = asks[i]?.works[Number(as.slice(1))]
        // Only these parts were asked for, and only they are read. See `provenIn`.
        if (work && ok && data) known.current.set(pinKey(work), { contract: null, validation: null, ...(data as object) } as unknown as Picture)
      }
    })
    return works.map((work) => ({ ...work, picture: known.current.get(pinKey(work)) ?? null }))
  }, [works, asks, answers])
}

// ── In which order ───────────────────────────────────────────────────────────

/** What needs somebody first, then what moves, then what rests. */
export const ORDER: readonly State[] = ["waiting", "stuck", "wrong", "working", "in_progress", "in_review", "todo", "blocked", "paused", "unproven", "done", "canceled"]
const HOUR = 3_600_000
/** A wish of a moment ago stands first, before anybody agreed on anything: whoever said it looks for it. */
const isFresh = ({ goal }: Work, now: number): boolean => (goal.state === "draft" || goal.state === "contract") && now - goal.created < HOUR

export function inOrderOf(works: readonly Work[], kept: ReadonlySet<string>, now: number): Work[] {
  const rank = new Map(works.map((work) => [work, isFresh(work, now) ? -2 : kept.has(pinKey(work)) ? -1 : ORDER.indexOf(markOf(work))]))
  return [...works].sort((a, b) => rank.get(a)! - rank.get(b)! || b.goal.created - a.goal.created || a.goal.id.localeCompare(b.goal.id))
}

// ── Goals that somebody keeps at the top of the column ───────────────────────

export const pinKey = ({ factory, project, goal }: { factory: { id: string }; project: { id: string }; goal: { id: string } }): string => `${factory.id}/${project.id}/${goal.id}`
const isList = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string")
const read = () => new Set(readJson("goals-kept", [], isList))
const pins = createStore<ReadonlySet<string>>(read())
onElsewhere((name) => {
  if (name === null || name === "goals-kept") pins.set((now) => (JSON.stringify([...now]) === JSON.stringify([...read()]) ? now : read()))
})
export const usePins = (): ReadonlySet<string> => useStore(pins, (all) => all)
export const isPinned = (key: string): boolean => pins.get().has(key)
export function pinGoal(key: string, on: boolean): void {
  const next = read()
  if (on) next.add(key)
  else next.delete(key)
  writePref("goals-kept", next.size ? JSON.stringify([...next]) : null)
  pins.set(next)
}
