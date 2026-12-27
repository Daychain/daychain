// Every factory that this device knows: those that these pages talk with, and those that the desktop app keeps a line to.

import { useMemo, useSyncExternalStore } from "react"
import { nameIn } from "../ask/name"
import { callsOf } from "../calls"
import type { Factory } from "../factory"
import { factories } from "../here"
import type { Status } from "../home/places"
import { useSeen } from "../home/places"
import type { State } from "../states"
import { useStore } from "../store"
import { isNear, THIS } from "../start/where"
import { useViews, type ConnectionView } from "./connect"
import { count } from "./project"
import { doOf, sayWhy } from "./why"

export type Seat = {
  id: string
  name: string
  where: string
  /** What the pages talk with. Null for one that only the desktop app knows, because it could not be reached yet. */
  factory: Factory | null
  view: ConnectionView | null
  status: Status | null
  state: State
  /** The word at the end of its line, when the one of the state does not say enough: "3 questions". */
  word?: string
  /** What the matter is, in a sentence. "" when all is well. */
  says: string
  /** When it was last heard. 0: not since this window was opened. */
  heard: number
  projects: number | null
}

/** What a factory does, from its own answer. */
function ofStatus({ data }: Status): Pick<Seat, "state" | "word" | "projects"> {
  if (!data) return { state: "todo", word: "Connecting", projects: null }
  const { waiting, working, projects, state } = data
  if (waiting.length) return { state: "waiting", word: count(waiting.length, "question"), projects: projects.length }
  if (state !== "running" && projects.length) return { state: "paused", projects: projects.length }
  return working ? { state: "working", projects: projects.length } : { state: "idle", word: projects.length ? "Nothing to do" : "No project yet", projects: projects.length }
}

/** What the desktop app says about its line to one. */
function ofView(view: ConnectionView): Pick<Seat, "state" | "word" | "says" | "heard"> {
  const { state } = view
  if (state.is === "off") return { state: "paused", word: "Switched off", says: "You switched it off here. It goes on with its work.", heard: 0 }
  if (state.is === "connecting") return { state: "todo", word: "Connecting", says: "", heard: state.lastSeen ?? 0 }
  if (state.is === "ready") return { state: "idle", word: "Connected", says: "", heard: state.since }
  // It answers, and cannot be used: that is another thing than silence.
  const stopped = state.is === "stopped" && state.why !== "signed-out" ? { word: "Not connected" } : {}
  return { state: state.why === "signed-out" ? "out" : "away", ...stopped, says: `${sayWhy(state.why, { name: view.name, server: view.where, login: view.login })} ${doOf(state.why)}`.trim(), heard: state.lastSeen ?? 0 }
}

export function useSeats(): Seat[] {
  const all = useStore(factories, (list) => list)
  const { seen } = useSeen()
  const views = useViews()
  const [subscribe, inside] = useMemo(() => {
    const lines = all.map((factory) => callsOf(factory).status)
    return [
      (tell: () => void) => {
        const stops = [...lines.map((line) => line.subscribe(tell)), ...all.map(({ seat }) => seat.subscribe(tell))]
        return () => stops.forEach((stop) => stop())
      },
      () => all.map((factory, i) => `${lines[i]!.get().is} ${lines[i]!.get().is === "away" ? lines[i]!.get().heard : 0} ${factory.seat.get().name}`).join("\n"),
    ] as const
  }, [all])
  const lines = useSyncExternalStore(subscribe, inside)

  return useMemo(() => {
    const known = all.map((factory): Seat => {
      const view = views.find(({ id }) => id === factory.id) ?? null
      const status = seen.find((each) => each.factory === factory)?.status ?? null
      const line = callsOf(factory).status.get()
      const base = { id: factory.id, name: nameIn(factory, status?.data?.name), where: isNear(factory) ? `On ${THIS}` : factory.seat.get().where, factory, view, status, heard: line.heard }
      // The app knows why its line to one on another computer does not stand. The page would only know that nobody answers.
      if (view && view.state.is !== "ready") return { ...base, ...ofView(view), projects: status?.data?.projects.length ?? null }
      if (!factory.login.get().token) return { ...base, state: "out", says: "Nobody is signed in to it on this device.", projects: null }
      if (line.is === "away") return { ...base, state: "away", says: "We ask it again by ourselves, and show what waits there as soon as it answers.", projects: status?.data?.projects.length ?? null }
      return { ...base, says: "", ...(status ? ofStatus(status) : { state: "todo" as const, word: "Connecting", projects: null }) }
    })
    const more = views.filter(({ id }) => !all.some((factory) => factory.id === id)).map((view): Seat => ({ id: view.id, name: view.name, where: view.where, factory: null, view, status: null, projects: null, ...ofView(view) }))
    return [...known, ...more]
  }, [all, seen, views, lines])
}
