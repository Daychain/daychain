// What the parts of "For you" have in common: every project you can see, who you are there, and the work in it.

import { useMemo } from "react"
import { useEach, type Item } from "../calls"
import type { Factory } from "../factory"
import { tidy } from "../goal/words"
import type { Goal, Place, Task } from "../home/order"
import { placesOf, sayPlace, useSeen } from "../home/places"
import { useLists, type Source } from "./lists"
import type { Me } from "./words"

/** A project, with who you are at its factory. */
export type Spot = Place & {
  /** What the factory is called. */
  name: string
  me: Me
  /** Where something of it comes from, in a row with others. "" when there is only this one. */
  place: string
}
export type Spots = {
  here: Factory[]
  spots: Spot[]
  /** Whether every factory answered which projects it has, or why it did not. */
  sources: Source[]
  /** What stands under the title: over how much this page looks. */
  over: string
}

const NOTHING = {} as const

export function useSpots(): Spots {
  const { seen, here } = useSeen()
  const all = useEach(here, "me.get", NOTHING)
  return useMemo(() => {
    const places = placesOf(seen)
    const spots = places.flatMap((place): Spot[] => {
      const me = all.find(({ factory }) => factory === place.factory)?.got.data?.person
      return me ? [{ factory: place.factory, project: place.project, name: place.name, me: { id: me.id, name: me.name }, place: places.length > 1 ? sayPlace(place, places) : "" }] : []
    })
    const nameOf = (factory: Factory): string => seen.find((each) => each.factory === factory)?.name ?? ""
    const sources = [...seen.map(({ factory, name, status }): Source => ({ factory, name, got: status })), ...all.map(({ factory, got }): Source => ({ factory, name: nameOf(factory), got }))]
    const over = here.length > 1 ? "From all your factories, in one list." : places.length > 1 ? `From all projects of ${seen[0]!.name}, in one list.` : "Everything that is asked, answered, said and decided."
    return { here, spots, sources, over }
  }, [seen, here, all])
}

/** So many of a list are read at a time. */
export const PART = 200
export const askAll = <T extends object>(spots: readonly Spot[], more: T) => spots.map(({ factory, project }) => ({ factory, input: { project: project.id, ...more } }))
export const sourcesOf = (spots: readonly Spot[], lists: readonly Source["got"][]): Source[] => spots.map(({ factory, name }, i) => ({ factory, name, got: lists[i]! }))

export type Work = {
  goals: readonly Goal[]
  tasks: readonly Task[]
  agents: readonly Item<"agents.list">[]
  goalOf: (about: { kind: string; id: string } | null) => Goal | undefined
  taskOf: (id: string | null) => Task | undefined
  /** A sentence of the record with titles in place of ids. */
  say: (text: string) => string
}

/** The goals, the tasks and the team of each project, in the order of the projects. Only their names are taken from here, so nothing waits for them. */
export function useWork(spots: readonly Spot[]): Work[] {
  const goals = useLists("goals.list", askAll(spots, { limit: PART }))
  const tasks = useLists("tasks.list", askAll(spots, { limit: PART }))
  const agents = useLists("agents.list", askAll(spots, { limit: PART }))
  return useMemo(
    () =>
      spots.map((_, i): Work => {
        const [its, pieces, team] = [goals.lists[i]?.data?.items ?? [], tasks.lists[i]?.data?.items ?? [], agents.lists[i]?.data?.items ?? []]
        const names = new Map([...its, ...pieces].map(({ id, title }) => [id, `“${title}”`]))
        const taskOf = (id: string | null) => pieces.find((task) => task.id === id)
        const goalAt = (id: string | null | undefined) => its.find((goal) => goal.id === id)
        return {
          goals: its,
          tasks: pieces,
          agents: team,
          taskOf,
          goalOf: (about) => (about === null ? undefined : goalAt(about.kind === "goal" ? about.id : taskOf(about.id)?.goal)),
          say: (text) => tidy(text, names),
        }
      }),
    [spots, goals.lists, tasks.lists, agents.lists],
  )
}
