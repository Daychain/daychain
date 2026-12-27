// Who sounds how. It is for sessions that speak in a colleague's name: at work with tools, a short session, and a judge's letter. A session that judges,
// signs or tries the product never asks here, so nobody can make a judge milder with a friendly voice, and changing a voice needs no owner's yes.

import type { Crew, Role } from "../contract"
import { OTHERS, type Voice } from "./types"

/** The voice of this name, or the line of the role for a name without one. Null: speak plainly. */
export function voiceOf({ voices, talk }: Pick<Crew, "voices" | "talk">, role: Role, name: string): Voice | null {
  const all = talk?.voices === false ? undefined : voices?.[role], of = (key: string): Voice | undefined => (all && Object.hasOwn(all, key) ? all[key] : undefined)
  return of(name) ?? of(OTHERS) ?? null
}
