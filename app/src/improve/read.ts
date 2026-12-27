// What the list of improvements reads, and how it stays fresh.

import { useCallback, useEffect, useMemo } from "react"
import { useCalls, useChange, useList, useRead, wordsOf, type ChangeName, type Got, type Listed, type Problem, type Said } from "../calls"
import { useName } from "../ask/name"
import { usePlaces, useAble, type Places } from "../goals"
import { useFactory } from "../here"
import { usePlace } from "../place"
import { usePick } from "../remember"
import { plain } from "./said"
import type { Improvement } from "./words"

const PART = 200
/** So many are read at most. More than 600 are never open, and what is over stands at the end. */
export const ENOUGH = 1_000

/** The projects of this factory that have such a list, which of them shows, and how to show another one. */
export function useWhere(given?: string): { places: Places; here: Places[number] | null; show: (project: string) => void } {
  const factory = useFactory()
  const { ws } = usePlace()
  const places = useAble(usePlaces(factory), "improvements.list")
  const [picked, show] = usePick("improve/project", "")
  const here = [given, picked, ws].map((id) => places.find(({ project }) => project.id === id)).find(Boolean) ?? places[0] ?? null
  return { places, here, show }
}

export type Which = { kind?: Improvement["kind"]; about?: Improvement["about"]; mine?: true; outside?: true; words?: string; days?: number; like?: string }

/** The whole list, part after part. */
export function useImprovements(project: string | null, which: Which): Got<Listed<Improvement>> {
  const [list, readMore] = useList("improvements.list", project === null ? null : { project, limit: PART, ...which })
  const count = list.data?.items.length ?? 0
  const more = list.is === "there" && list.data.more && count < ENOUGH
  useEffect(() => {
    if (more) readMore()
  }, [more, count, readMore])
  return list
}

/** What a list says about itself. `useList` keeps only its lines, so the smallest part of it is read for this. */
export function useNotes(project: string | null): string[] {
  const { data } = useRead("improvements.list", project === null ? null : { project, limit: 1 })
  return useMemo(() => (data?.notes ?? []).map((note) => plain(note)).filter(Boolean), [data])
}

type About = "improvements" | "issues" | "goals"
/** A change of the same kind makes everything on the screen old that is about it. */
const CHANGES: Record<About, readonly ChangeName[]> = { improvements: ["improvements.edit", "signals.report"], issues: ["issues.sync"], goals: ["goals.cancel"] }

/**
 * Reads again what is on the screen. The calls know which answers a change makes old by the first word of its name, and a
 * report changes the list, a start makes a goal, and what comes from GitHub is both. When `calls/fresh.ts` knows it, this goes.
 */
export function useAgain(project: string | null): (...about: About[]) => void {
  const { reads } = useCalls()
  return useCallback((...about) => project !== null && about.forEach((each) => CHANGES[each].forEach((name) => reads.changed(name, { project } as never))), [reads, project])
}

/** Something happened to an improvement of this project. The factory tells of it, and nothing in `calls/fresh.ts` listens yet. */
export function useFresh(project: string | null): void {
  const { hear } = useCalls()
  const again = useAgain(project)
  useEffect(() => (project === null ? undefined : hear((event) => event.type.startsWith("improvement.") && event.project === project && again("improvements", "issues"))), [hear, project, again])
}

/** Why something was not done, without numbers and commands. */
export function useSaid(titleOf?: (id: string) => string | undefined): (why: Problem) => Said {
  const name = useName()
  return (why) => {
    const { what, now } = wordsOf(why, name)
    return { what: plain(what, titleOf), now }
  }
}

/** A change of this part. It reads again what it touches beyond its own name, and says why it was not done. */
export function useAct<N extends ChangeName>(name: N, project: string | null, touches: readonly About[] = ["improvements", "issues"], titleOf?: (id: string) => string | undefined) {
  const change = useChange(name)
  const again = useAgain(project)
  const said = useSaid(titleOf)
  const { now, send: give } = change
  const send = useCallback<typeof give>(
    async (input, options) => {
      const end = await give(input, options)
      if (end.is !== "no") again(...touches)
      return end
    },
    [give, again, touches.join()],
  )
  return { ...change, send, why: now.is === "no" || now.is === "lost" ? said(now.why) : null }
}
