// What these pages read, how it stays fresh, and what can be done. Most of it is in the catalogue and no factory can do it yet:
// it is asked for as soon as the table of the calls knows its name.

import { useCallback, useEffect } from "react"
import { useCalls, useList, useRead, type ChangeName, type ChangeOptions, type Job, type Name as Asked } from "../calls"
import { useDo } from "../connect/use"
import { useFactory } from "../here"
import { useAble, usePlaces, type Places } from "../goals"
import { usePlace } from "../place"
import { usePick } from "../remember"
import type { Input, Name } from "./words"

/** The projects of this factory, which of them shows, and how to show another one. */
export function useProduct(given?: string): { places: Places; here: Places[number] | null; show: (project: string) => void } {
  const factory = useFactory()
  const { ws } = usePlace()
  const places = usePlaces(factory)
  const [picked, show] = usePick("live/project", "")
  // One whose product is live comes before one that has none.
  const live = useAble(places, "releases.list" as Asked)
  const here = [given, picked, ws].map((id) => places.find(({ project }) => project.id === id)).find(Boolean) ?? live[0] ?? places[0] ?? null
  return { places, here, show }
}

const NOUNS = ["releases.list", "places.list", "copies.list", "jobs.list"] as const
/** A version that goes live changes the place it runs in, its data and what waits. The calls know what is old by the first word of a name only. */
export function useLiveAgain(project: string): () => void {
  const { reads } = useCalls()
  return useCallback(() => NOUNS.forEach((name) => reads.changed(name as ChangeName, { project } as never)), [reads, project])
}

/** Something happened to what customers have. Of a place, a copy and a domain nothing in `calls/fresh.ts` hears yet. */
export function useLiveFresh(project: string): void {
  const { hear } = useCalls()
  const again = useLiveAgain(project)
  useEffect(() => hear((event) => /^(release|place|copy|domain)\./.test(event.type) && (event.project === null || event.project === project) && again()), [hear, project, again])
}

/** One change, with the words for when it did not work. `again`: as if nothing had been pressed yet. */
export function useDoes<N extends Name>(name: N, project?: string) {
  // change/soon.ts hands everything of `useChange` on, and names all of it but this.
  return useDo(name, project) as ReturnType<typeof useDo<N>> & { again: () => void }
}

/** A change of what is live. Everything on the screen about it is read again after it. */
export function useAct<N extends Name>(name: N, project: string) {
  const doing = useDoes(name, project)
  const again = useLiveAgain(project)
  const { send: give } = doing
  const send = useCallback(
    async (input: Input<N>, options?: ChangeOptions) => {
      const end = await give(input, options)
      if (end.is !== "no") again()
      return end
    },
    [give, again],
  )
  return { ...doing, send }
}

const RUNNING = { state: "running", limit: 50 } as const
/** Long work of this kind that goes on now, whoever began it, also in another window. */
export function useGoing(names: readonly Name[], project: string | null): Job | null {
  const [list] = useList("jobs.list", RUNNING)
  return list.data?.items.find((job) => (names as readonly string[]).includes(job.operation) && job.project === project) ?? null
}

/** The service tells of the end of long work only, and not of its steps. Whoever looks at them wants them as they happen. */
const STEP_MS = 2_000

/** One piece of long work, as far as it is now. */
export function useJob(job: string) {
  const { reads } = useCalls()
  const got = useRead("jobs.get", { job })
  const over = !!got.data?.ended
  useEffect(() => {
    if (over) return
    const timer = setInterval(() => document.visibilityState !== "hidden" && reads.look("jobs.get", { job }), STEP_MS)
    return () => clearInterval(timer)
  }, [reads, job, over])
  return got
}
