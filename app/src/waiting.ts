// The one number of the app: how many things wait for you, over all factories. It stands at Home, on the phone, at the icon
// and in the menu bar. It is the length of the list that Home shows. The frame counts it in one place, and everybody else
// reads it here, so no two of them can say different things.

import { useEffect, useMemo, useRef } from "react"
import { OPEN as OPEN_QUESTIONS } from "./ask/now"
import { useWaiting as useThings, type Waiting } from "./ask/waiting"
import { callsOf, useRead } from "./calls"
import type { Factory } from "./factory"
import { factories, useApp, useFactory } from "./here"
import { useFactories } from "./home/places"
import { createStore, useStore } from "./store"
import { inWords } from "./words"

const NOTHING = {} as const

/** What waits at each factory, by its id. One of which it is not known is not in here. */
const counts = createStore<ReadonlyMap<string, number>>(new Map())

/** The things themselves, for whoever calls a person: a message is about one of them and about nothing else. */
export const waitingThings = createStore<Waiting>({ things: [], unknown: [] })

/** A service from before the newer calls says it in its own way. */
function before(factory: Factory): number | null {
  const got = callsOf(factory).reads.get("questions.list", OPEN_QUESTIONS)
  if (got.is !== "failed" || !["protocol", "not-found"].includes(got.why.code)) return null
  const { workstreams, loads } = factory.app.get()
  return loads.workstreams === "ready" ? workstreams.reduce((sum, { waiting }) => sum + waiting, 0) : null
}

/** Counts, for the whole app. The frame does this once, as long as it stands. */
export function useCounting(): void {
  const { here } = useFactories()
  const waiting = useThings(here)
  const { things, unknown } = waiting
  useEffect(() => waitingThings.set(waiting), [waiting])
  useEffect(() => {
    const count = () => {
      const now = new Map<string, number>()
      for (const factory of here) {
        const known = things.filter((thing) => thing.factory === factory).length
        // Something that is known to wait is said, also when it may be more. That nothing waits is only said when it is sure.
        const n = known || (unknown.some((each) => each.factory === factory) ? null : 0)
        const said = n || (before(factory) ?? n)
        if (said !== null) now.set(factory.id, said)
      }
      const last = counts.get()
      if (now.size !== last.size || [...now].some(([id, n]) => last.get(id) !== n)) counts.set(now)
    }
    count()
    const stops = here.map((factory) => factory.app.subscribe(count))
    return () => stops.forEach((stop) => stop())
  }, [here, things, unknown])
}

const sum = (known: ReadonlyMap<string, number>, all: readonly Factory[]): number | null => {
  const said = all.flatMap(({ id }) => known.get(id) ?? [])
  return said.length ? said.reduce((total, count) => total + count, 0) : null
}
/** How many things wait at a factory, or at several together. Null: it is not known. */
export const waitingAt = (...all: Factory[]): number | null => sum(counts.get(), all)
/** Tells when it is another number. Returns the function that ends it. */
export const watchWaiting = (tell: () => void): (() => void) => counts.subscribe(tell)

/** The same in words: "Four things wait for you". Nothing for none: that is only said where everything was asked. */
export const sayWaits = (count: number): string => (count ? `${inWords(count)} ${count === 1 ? "thing waits" : "things wait"} for you` : "")

/** The number, in a view. Null as long as it is not known: then there is no number, and never "Nothing waits". */
export function useWaiting(): number | null {
  const all = useStore(factories, (list) => list)
  return useStore(counts, (known) => sum(known, all))
}

/** How many colleagues of this factory work now. Null as long as it is not known. */
export function useAtWork(): number | null {
  const status = useRead("factory.status", NOTHING)
  const before = useApp((state) => (state.loads.workstreams === "ready" ? state.workstreams.reduce((sum, { working }) => sum + working, 0) : null))
  return status.data ? status.data.projects.reduce((sum, { working }) => sum + working, 0) : status.is === "failed" ? before : null
}

/** The goal of the first thing that waits here, and who works in it. It stands beside where there is very much room. */
export function useLead(): { project: string; goal: string; agent: string | null } | null {
  const factory = useFactory()
  const questions = useRead("questions.list", OPEN_QUESTIONS)
  const first = questions.data?.items.find(({ about }) => about?.kind === "goal" || about?.kind === "task")
  const project = first?.project
  // A question about a piece of work belongs to the goal of that work.
  const asked = useRead("tasks.get", first?.about?.kind === "task" ? { project: first.project, task: first.about.id } : null)
  const goal = first?.about?.kind === "goal" ? first.about.id : (asked.data?.task.goal ?? undefined)
  const agents = useRead("agents.list", project ? { project, state: "working", limit: 50 } : null)
  const tasks = useRead("tasks.list", project && goal ? { project, goal, status: ["in_progress", "in_review"], limit: 50 } : null)
  const agent = agents.data?.items.find(({ task }) => tasks.data?.items.some(({ id }) => id === task))?.id ?? null
  // The same words are the same thing: what stands beside is not made anew with each answer.
  const last = useRef<{ project: string; goal: string; agent: string | null } | null>(null)
  return useMemo(() => {
    const now = project && goal ? { project, goal, agent } : null
    if (JSON.stringify(now) !== JSON.stringify(last.current)) last.current = now
    return last.current
  }, [factory, project, goal, agent])
}
