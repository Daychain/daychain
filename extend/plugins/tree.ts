// A change to the files of a factory, tried out before anybody sees it. Nothing
// here writes: apply() of factory/ does that, after the yes.

import type { Ask, Change, Problem, Result, Where } from "../contract"
import { read, type Reading } from "../../factory/src/read"
import type { Draft } from "../../factory/src/resolve"
import { ahead, dryRun, no } from "../../factory/src/tried"

export { ahead, no }
export type Texts = Record<string, string | null>

export type Imagined = { change: Change; /** What the owner would be asked because of this change and not before it. */ asks: Ask[]; draft: Draft }

/** What the factory would be with these files in it. A change that breaks something is refused with the reason. */
export function imagine(reading: Reading, where: Where, texts: Texts, says: string[]): Result<Imagined> {
  const made = dryRun(reading, where, texts, says)
  return made.ok ? { ok: true, value: { change: made.value.tried.change, asks: made.value.tried.asks, draft: made.value.draft } } : made
}

/** Opens a factory that can take a change. */
export async function openTree(where: Where): Promise<{ ok: true; reading: Reading } | { ok: false; problems: Problem[] }> {
  const reading = await read(where)
  if (reading.draft.factory) return { ok: true, reading }
  const wrong = reading.draft.problems.filter(item => item.level === "error")
  return { ok: false, problems: wrong.length ? wrong : no("there is no factory in this folder that can be read", "Run daychain check to see why.").problems }
}
