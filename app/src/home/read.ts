// Everything Home reads, from all factories at once. Each answer comes when it comes: what is there already is shown.

import { useEffect, useMemo, useState } from "react"
import { useWaiting, type Thing } from "../ask/waiting"
import { callsOf, useEach, type Problem } from "../calls"
import { troubles, useAble, type Goals } from "../goals"
import type { Factory } from "../factory"
import { useMany } from "./many"
import { newFrom, newsOf, onItsWay, type GoalPicture, type News, type Place, type Work } from "./order"
import { placesOf, useSeen, type Seen } from "./places"

const LIVE = ["draft", "contract", "planned", "running", "validating", "paused"] as const
const OVER = ["done", "done_with_exceptions"] as const
const OPEN = ["todo", "in_progress", "in_review"] as const
/** So many goals are looked at closely: what was agreed, and what is proven of it. The others show without that. */
const CLOSE = 16
const NOTHING = {} as const

/** A factory of which it is not known what waits there. `why` is null as long as it is being read. */
export type Unknown = { factory: Factory; name: string; why: Problem | null; away: boolean }

export type HomeRead = {
  seen: Seen[]
  /** Where somebody is signed in. The same list for as long as that is so. */
  here: Factory[]
  out: Factory[]
  places: ReturnType<typeof placesOf>
  /** What waits for you, at all of them. */
  things: Thing[]
  unknown: Unknown[]
  works: Work[]
  /** The newest finished goals. */
  finished: Work[]
  since: number | null
  news: News
  /** Where the goals cannot be read, although the factory answers. */
  unread: Goals["failed"]
  /** Whether the goals of every place are known. Before that nobody is told that there are none. */
  goalsKnown: boolean
}

/** When you last looked, as it was when you came. It holds until you were away for a while: what is new stays new while you read it. */
const visits = new Map<string, { since: number | null; left: number }>()
const VISIT_MS = 30 * 60_000
/** Another person at the same factory has another visit. */
const visitOf = (factory: Factory): string => `${factory.id}/${factory.app.get().me?.user.id ?? ""}`

function useSince(factories: readonly Factory[]): number | null {
  const known = useEach(factories, "me.looked", NOTHING).flatMap(({ factory, got }) => {
    if (!got.data) return []
    const visit = visits.get(visitOf(factory))
    if (visit && Date.now() - visit.left < VISIT_MS) return visit.since ?? []
    visits.set(visitOf(factory), { since: got.data.at, left: Date.now() })
    return got.data.at ?? []
  })
  return known.length ? Math.min(...known) : null
}

const LOOK_MS = 5_000
const LOOK_AGAIN_MS = 60_000
/** Tells every factory that you looked, once Home was in front of somebody for five seconds, and again while it stays there. */
export function useLook(factories: readonly Factory[], active: boolean): void {
  useEffect(() => {
    if (!active) return
    const look = (): void => {
      if (document.visibilityState === "hidden" || !document.hasFocus()) return
      for (const factory of factories) {
        if (callsOf(factory).status.get().is !== "here") continue
        const visit = visits.get(visitOf(factory))
        if (visit) visit.left = Date.now()
        void callsOf(factory).change("me.look", {})
      }
    }
    let again: ReturnType<typeof setInterval> | undefined
    const first = setTimeout(() => {
      look()
      again = setInterval(look, LOOK_AGAIN_MS)
    }, LOOK_MS)
    return () => {
      clearTimeout(first)
      clearInterval(again)
    }
  }, [factories, active])
}

/** Whether something that waits for you was asked for this goal. */
const asksYou = (things: readonly Thing[], { factory, project, goal, tasks }: Work): boolean =>
  things.some((thing) => {
    if (thing.kind !== "question" || thing.factory !== factory || thing.question.project !== project.id) return false
    const { about } = thing.question
    return about?.kind === "goal" ? about.id === goal.id : about?.kind === "task" && tasks.some(({ id }) => id === about.id)
  })

export function useHome(now: number): HomeRead {
  const { seen, here, out } = useSeen()
  const waiting = useWaiting(here)
  const me = useEach(here, "me.get", NOTHING)
  const places = useMemo(() => placesOf(seen), [seen])
  // The example, and a factory of before, cannot have goals. They are not asked, so that it never reads as a failure.
  const able = useAble(places, "goals.list")
  const of = <T extends object>(more: T) => able.map(({ factory, project }) => ({ factory, input: { project: project.id, ...more } }))
  const live = useMany("goals.list", of({ state: [...LIVE], limit: 200 }))
  const over = useMany("goals.list", of({ state: [...OVER], limit: 20 }))
  const tasks = useMany("tasks.list", of({ status: [...OPEN], limit: 200 }))
  const agents = useMany("agents.list", of({ limit: 200 }))
  const since = useSince(here)
  const from = newFrom(since, now)

  const first = useMemo(() => {
    const work = (place: Place, i: number, list: typeof live): Work[] => {
      const reads = me.find(({ factory }) => factory === place.factory)?.got.data?.person?.role === "viewer"
      const known = !waiting.unknown.some(({ factory }) => factory === place.factory)
      return (list[i]?.data?.items ?? []).map((goal) => {
        const it: Work = { ...place, goal, tasks: (tasks[i]?.data?.items ?? []).filter((task) => task.goal === goal.id), agents: agents[i]?.data?.items ?? [], picture: null }
        // A list that you agreed with a moment ago still counts as a question until the factory took it. It is not somebody else's.
        return goal.questions && (reads || (known && goal.state !== "planned" && !asksYou(waiting.things, it))) ? { ...it, others: true } : it
      })
    }
    return { works: able.flatMap((place, i) => work(place, i, live)), finished: able.flatMap((place, i) => work(place, i, over)).sort((a, b) => b.goal.updated - a.goal.updated) }
  }, [able, live, over, tasks, agents, me, waiting])

  // The minute goes on, and a goal does not become new by it: the day is enough to choose which are looked at.
  const recent = Math.floor(from / 3_600_000) * 3_600_000
  const close = useMemo(() => {
    const { moves, turn, stuck } = onItsWay(first.works)
    return [...first.finished.filter(({ goal }, i) => i < 2 || goal.updated >= recent), ...stuck, ...moves, ...turn].slice(0, CLOSE)
  }, [first, recent])
  const pictures = useMany("goals.get", close.map(({ factory, project, goal }) => ({ factory, input: { project: project.id, goal: goal.id } })))

  return useMemo(() => {
    const picture = (work: Work): GoalPicture | null => {
      const at = close.findIndex((each) => each.factory === work.factory && each.project.id === work.project.id && each.goal.id === work.goal.id)
      return at === -1 ? null : (pictures[at]?.data ?? null)
    }
    const [works, finished] = [first.works, first.finished].map((all) => all.map((work) => ({ ...work, picture: picture(work) }))) as [Work[], Work[]]
    const unknown = waiting.unknown.map(({ factory, why }): Unknown => ({ factory, why, name: seen.find((each) => each.factory === factory)?.name ?? "", away: why?.code === "away" }))
    return {
      seen, here, out, places, things: waiting.things, unknown, works, finished, since,
      // A factory that does not answer is told once, for everything of it.
      unread: troubles(able, live).filter(({ why }) => why.code !== "away"),
      news: newsOf([...works, ...finished].map(({ goal }) => goal), pictures.flatMap(({ data }) => (data ? [data] : [])), from),
      goalsKnown: seen.every(({ status }) => status.is === "there") && [...live, ...over].every(({ is }) => is === "there"),
    }
  }, [seen, here, out, places, able, waiting, first, close, pictures, since, from, live, over])
}

/** True after a moment. What takes less shows nothing, and what takes longer is not waited for. */
export function useAfter(ms: number): boolean {
  const [over, setOver] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setOver(true), ms)
    return () => clearTimeout(timer)
  }, [ms])
  return over
}
