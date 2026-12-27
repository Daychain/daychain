// Where a report about Daychain goes: to a project in which Daychain itself is worked on, when one of your factories has
// one. Otherwise nobody gets it by itself, and it is a text that you send yourself.

import { useMemo } from "react"
import type { Input } from "../calls"
import type { Factory } from "../factory"
import { useAble } from "../goals"
import { useMany } from "../home/many"
import { placesOf, useSeen } from "../home/places"

export type Kind = Extract<NonNullable<Input<"signals.report">["kind"]>, "fault" | "wish">

export type Where =
  | { is: "looking" }
  | { is: "factory"; factory: Factory; project: string; name: string }
  /** `silent`: factories that did not say whether they take such reports. */
  | { is: "yourself"; silent: string[] }

export function useWhere(): Where {
  const { seen } = useSeen()
  const all = useMemo(() => placesOf(seen), [seen])
  const places = useAble(useAble(all, "improvements.settings"), "signals.report")
  const settings = useMany("improvements.settings", places.map(({ factory, project }) => ({ factory, input: { project: project.id } })))
  const who = useMany("me.get", places.map(({ factory }) => ({ factory, input: {} })))
  return useMemo(() => {
    // Whoever may only look there cannot report there, and then it is a text to send.
    const at = places.findIndex((_, i) => settings[i]?.data?.daychain === true && who[i]?.data?.may.includes("signals.report"))
    const home = places[at]
    if (home) return { is: "factory", factory: home.factory, project: home.project.id, name: home.name }
    if (seen.some(({ status }) => status.is === "loading") || [...settings, ...who].some(({ is }) => is === "loading")) return { is: "looking" }
    const silent = [...seen.filter(({ status }) => status.is !== "there").map(({ name }) => name), ...places.filter((_, i) => settings[i]?.is === "failed" || who[i]?.is === "failed").map(({ name }) => name)]
    return { is: "yourself", silent: [...new Set(silent)] }
  }, [places, settings, who, seen])
}
