// How far somebody is with setting up, and what they chose on the way. It is kept on this device, so a window that closes
// in the middle opens where it was. What the factory knows already is asked there and never taken from here.

import type { Factory } from "../factory"
import { usePick } from "../remember"
import { goPage } from "../rooms"

export type Step = "welcome" | "models" | "project" | "team" | "wish"
export type Preset = "careful" | "balanced" | "hands-off"

export type Begun = {
  step: Step
  /** The project that is being set up. Null until there is one. */
  project: string | null
  /** The models by their id. Null: the first one that can work. */
  maker: string | null
  /** Null: the first one of another provider. "same": one model does both, because somebody wanted that. */
  judge: string | "same" | null
  dayUsd: number
  preset: Preset
  /** What it is, in the person's own sentence. "" until they wrote or accepted one. */
  about: string
  /** How it is tested and started, when nobody could find that out. */
  check: string
  start: string
  /** The folder that was brought stays as it is. A project that began here has none. */
  from: "folder" | "address" | "nothing" | null
  /** Somebody said "Later", or came to the end. Then it does not open by itself any more. */
  over: boolean
}

/** The project that a factory can show to look around in. Nothing in it is real. */
export const EXAMPLE = "demo"

export const FIRST: Begun = { step: "welcome", project: null, maker: null, judge: null, dayUsd: 20, preset: "balanced", about: "", check: "", start: "", from: null, over: false }
const STEPS: readonly unknown[] = ["welcome", "models", "project", "team", "wish"]
const KEY = "start"

const isBegun = (value: unknown): value is Begun => {
  const it = value as Partial<Begun> | null
  return !!it && typeof it === "object" && STEPS.includes(it.step) && typeof it.dayUsd === "number" && typeof it.about === "string" && typeof it.over === "boolean"
}

export function useBegun(): [Begun, (next: Partial<Begun>) => void] {
  const [begun, set] = usePick<Begun>(KEY, FIRST, isBegun)
  return [begun, (next) => set((now) => ({ ...now, ...next }))]
}

/** Opens the way to a new project, or goes on with one that is not set up to its end. The models stay as they were chosen. */
export function goStart(factory: Factory, project: string | null = null): void {
  const kept = factory.memory.picks.get()[KEY]
  const before = isBegun(kept) ? kept : FIRST
  factory.memory.setPick(KEY, { ...FIRST, maker: before.maker, judge: before.judge, dayUsd: before.dayUsd, over: true, step: "project", project })
  goPage(factory, "start")
}
