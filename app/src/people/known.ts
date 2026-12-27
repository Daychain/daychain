// Knowing an outside agent again: whether a request or a sign-in belongs to the program that somebody is connecting just now,
// and whether it has really come.

import type { Ask } from "../calls"
import type { State } from "../states"
import { asName } from "./lines"
import type { Program } from "./allowed"
import type { Connectable } from "./programs"

/** What somebody connects: one of the list, or any other by the name that they gave it. */
export type Wanted = Pick<Connectable, "id" | "name" | "kind">

/** These have a kind of their own. All others are "agent", and only their name tells them apart. */
const fits = (wanted: Wanted, kind: unknown, names: readonly (string | null | undefined)[]): boolean =>
  wanted.kind !== "agent" ? kind === wanted.kind : [wanted.id, asName(wanted.name)].some((id) => id !== "" && names.some((name) => asName(name ?? "").startsWith(id)))

/** Its request to be let in. */
export function asksIn(wanted: Wanted, ask: Ask): boolean {
  const input = (ask.input ?? {}) as { kind?: unknown; name?: unknown; says?: unknown }
  return ask.state === "open" && ask.operation === "programs.create" && ask.by.kind === "program" && fits(wanted, input.kind, [ask.by.name, typeof input.name === "string" ? input.name : null, typeof input.says === "string" ? input.says : null])
}
/** The newest sign-in that it has for this person. */
export const signInOf = (wanted: Wanted, programs: readonly Program[], me: string | null): Program | null =>
  programs.filter((program) => program.for.id === me && (program.state === "on" || program.state === "waits") && fits(wanted, program.kind, [program.name, program.says])).sort((a, b) => b.made - a.made)[0] ?? null

/** `daychain connect` asks the factory one thing itself, to see whether the line holds. That comes in the minute after the yes. */
const TRIAL_MS = 60_000
export type Came = "not" | "tried" | "yes"
/**
 * Whether it called. A call right after the sign-in was made can be the trial of the command, so it is only taken for the
 * program when another one follows: `first` is the call that was seen first while this page was open.
 */
export function cameOf({ made, used }: Pick<Program, "made" | "used">, first: number | null): Came {
  if (used === null) return "not"
  return used - made > TRIAL_MS || (first !== null && used > first) ? "yes" : "tried"
}

/** For its face: the eyes are open while it calls. The factory knows of an outside agent only when it last did, so a minute counts as now. */
export const faceIs = ({ state, used }: Pick<Program, "state" | "used">, now: number): State => (state === "on" && used !== null && now - used < 60_000 ? "working" : "idle")
