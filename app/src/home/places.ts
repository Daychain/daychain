// Every factory this app is connected to, and every project in them. Home shows them all, and a wish goes to one of them.

import { useMemo, useSyncExternalStore } from "react"
import { nameIn } from "../ask/name"
import { callsOf, useEach, type Got, type Output } from "../calls"
import type { Factory } from "../factory"
import { factories } from "../here"
import { useStore } from "../store"
import type { Place, Project } from "./order"

export type Status = Got<Output<"factory.status">>
export type Seen = { factory: Factory; name: string; status: Status }

const NOTHING = {} as const
const heardOf = (all: readonly Factory[]) => (tell: () => void) => {
  const stops = all.flatMap(({ login, seat }) => [login.subscribe(tell), seat.subscribe(tell)])
  return () => stops.forEach((stop) => stop())
}

/** The factories where somebody is signed in, and those where nobody is. */
export function useFactories(): { here: Factory[]; out: Factory[] } {
  const all = useStore(factories, (list) => list)
  const [subscribe, inside] = useMemo(() => [heardOf(all), () => all.map(({ login }) => (login.get().token ? "1" : "0")).join("")] as const, [all])
  const key = useSyncExternalStore(subscribe, inside)
  return useMemo(() => ({ here: all.filter((_, i) => key[i] === "1"), out: all.filter((_, i) => key[i] === "0") }), [all, key])
}

/** `here` stays the same list as long as nobody signs in or out. A list that is made new with every answer would ask again and again. */
export function useSeen(): { seen: Seen[]; here: Factory[]; out: Factory[] } {
  const { here, out } = useFactories()
  const got = useEach(here, "factory.status", NOTHING)
  return { seen: useMemo(() => got.map(({ factory, got: status }) => ({ factory, name: nameIn(factory, status.data?.name), status })), [got]), here, out }
}

/** A factory that does not answer now, and when it was last heard. 0: not since this window was opened. */
export type Away = { factory: Factory; name: string; heard: number }
export function useAway(seen: readonly Seen[]): Away[] {
  const [subscribe, inside] = useMemo(() => {
    const lines = seen.map(({ factory }) => callsOf(factory).status)
    return [
      (tell: () => void) => {
        const stops = lines.map((line) => line.subscribe(tell))
        return () => stops.forEach((stop) => stop())
      },
      () => lines.map((line) => (line.get().is === "away" ? String(line.get().heard) : "")).join(" "),
    ] as const
  }, [seen])
  const now = useSyncExternalStore(subscribe, inside)
  return useMemo(() => now.split(" ").flatMap((heard, i) => (heard === "" || !seen[i] ? [] : [{ factory: seen[i].factory, name: seen[i].name, heard: Number(heard) }])), [now, seen])
}

export const placesOf = (seen: readonly Seen[]): (Place & { project: Project; name: string })[] =>
  seen.flatMap(({ factory, name, status }) => (status.data?.projects ?? []).map((project) => ({ factory, project, name })))

/** What a project is called where several stand together. Two of the same name are told apart by their factory. */
export function sayPlace(place: Place, all: readonly (Place & { name: string })[]): string {
  const { project } = place
  const same = all.filter((each) => each.project.name === project.name)
  const at = same.length > 1 ? all.find((each) => each.factory === place.factory)?.name : undefined
  return at ? `${project.name} at ${at}` : project.name
}
