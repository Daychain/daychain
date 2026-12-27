// A change to the files of a factory, tried out on a copy in memory before anybody
// sees it. Nothing here writes: apply() does that, after a person has seen it.

import { version } from "./box"
import type { Change, FileChange, Lock, Problem, Result, Setting, Tried, Where } from "./contract"
import { digest, type Files } from "./files"
import { asksOf, changes, known } from "./guard"
import type { Library } from "./library"
import { type Reading, read } from "./read"
import { type Draft, resolveFiles } from "./resolve"
import { prefixOf } from "./site"
import { inPlace, toldBy } from "./told"
import { compare } from "./versions"

/** What files say afterwards, from the folder of the factory on. Null takes a file away. */
export type Texts = Record<string, string | Uint8Array | null>
export const no = (what: string, fix: string, file: string | null = null): { ok: false; problems: Problem[] } => ({ ok: false, problems: [{ level: "error", file, line: null, what, fix, spec: null }] })

/** The tree with other files in it, put together as if they were there already. */
export const imagine = (reading: Reading, files: Files): Draft => resolveFiles(files, reading.site, reading.machine)
export function changed(files: Files, texts: Texts): Files {
  const next = new Map(files)
  for (const [path, text] of Object.entries(texts)) if (text === null) next.delete(path); else next.set(path, typeof text === "string" ? new TextEncoder().encode(text) : text)
  return next
}
/** Leaves out what is the same already. */
export function change({ files, site }: Reading, where: Where, texts: Texts, says: string[]): Change {
  const prefix = prefixOf(where.tree, site)
  return { says, files: Object.entries(texts).flatMap(([path, content]): FileChange[] => { const now = files.get(path); return (now ? content !== null && digest(now) === digest(content) : content === null) ? [] : [{ path: `${prefix}${path}`, content, before: now ? digest(now) : null }] }) }
}

/** The factory as if these files were there already, for a change that is put together from several. */
export function ahead(reading: Reading, texts: Texts): Reading {
  const files = changed(reading.files, texts), draft = imagine(reading, files)
  return { ...reading, files, draft, resolution: { ...reading.resolution, settings: draft.settings.map(item => ({ ...item, waits: false })) } }
}

/** Settings that are not the same any more, in words. */
export function differing(before: readonly Pick<Setting, "key" | "value">[], after: readonly Pick<Setting, "key" | "value">[]): Tried["differences"] {
  const old = inPlace(before), now = inPlace(after)
  return [...new Set([...old.keys(), ...now.keys()])].sort().map(key => ({ key, says: changes(old.get(key) ?? null, now.get(key) ?? null, "") })).filter(item => item.says.length)
}

/** What the factory would be with these files. A change that breaks something is refused, and the reason names the file. The draft is for code of ours: a person gets `tried`. */
export function dryRun(reading: Reading, where: Where, texts: Texts, says: string[]): Result<{ tried: Tried; draft: Draft }> {
  const { draft, resolution, state } = reading, after = imagine(reading, changed(reading.files, texts)), key = (item: Problem): string => `${item.file} ${item.what}`
  const before = new Set(draft.problems.map(key)), stops = (item: Problem): boolean => item.level === "error" || item.level === "refused"
  // Where the main file could not be read, the rest was never looked at. What comes to light then is not the fault of this change.
  const wrong = after.problems.filter(item => stops(item) && !before.has(key(item)) && (draft.library !== null || item.file === null || Object.hasOwn(texts, item.file)))
  if (wrong.length) return { ok: false, problems: wrong }
  // A question moves when lines above it come or go. It is the same one then.
  const same = ({ origin: _, ...ask }: Tried["asks"][number]): string => JSON.stringify(ask), waiting = new Set(resolution.asks.map(same))
  const asks = after.factory ? asksOf(after.guarded, known(resolution.approval, state.kept()?.factory ?? null, after.guarded)).filter(ask => !waiting.has(same(ask))) : []
  return { ok: true, value: { tried: { change: change(reading, where, texts, says), differences: differing(draft.settings, after.settings), told: toldBy(draft, after), asks, problems: after.problems.filter(item => item.level !== "shown") }, draft: after } }
}
export function tried(reading: Reading, where: Where, texts: Texts, says: string[]): Result<Tried> {
  const made = dryRun(reading, where, texts, says)
  return made.ok ? { ok: true, value: made.value.tried } : made
}

/** A change that is worked out already, with everything that it makes different and what the owner is asked because of it. */
export async function weigh(where: Where, { files, says }: Change): Promise<Result<Tried>> {
  const reading = await read(where), prefix = prefixOf(where.tree, reading.site)
  return tried(reading, where, Object.fromEntries(files.map(({ path, content }) => [path.slice(prefix.length), content])), says)
}

/** For everything that needs a factory whose main file can be read. */
export async function open(where: Where): Promise<{ reading: Reading; library: Library; lock: Lock } | { ok: false; problems: Problem[] }> {
  const reading = await read(where), { library, problems } = reading.draft
  if (!library) return { ok: false, problems: problems.filter(item => item.level === "error") }
  if (library.lock && compare(library.lock.daychain, version) > 0) return { ok: false, problems: problems.filter(item => item.level === "refused").slice(0, 1) }
  return { reading, library, lock: library.lock ?? { version: 1, daychain: version, sources: [], ejected: [] } }
}
