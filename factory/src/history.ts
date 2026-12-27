// What the files of a factory said earlier, so that there is a way back from every
// change, also for somebody who has never used git. It is kept in the state folder of
// this machine, and never sent anywhere. Files with a mistake in them are not kept.

import type { Digest, Earlier, Result, Tried, Where } from "./contract"
import { digest, type Files, folderDigest } from "./files"
import { read, type Reading } from "./read"
import { belongs } from "./shelf"
import type { State } from "./state"
import { no, tried } from "./tried"

type Version = Omit<Earlier, "now"> & { files: Record<string, Digest> }
/** Each content once, however many versions have it. In base64, because a logo is no text. */
export type History = { versions: Version[]; contents: Record<Digest, string> }

const MOST = 40, MOST_FILES = 1_000, MOST_BYTES = 8 * 1024 * 1024, NONE: History = { versions: [], contents: {} }

/** Without the files of a repository that are not about the factory. Null when there are too many to keep them again and again. */
function ours(files: Files): Files | null {
  const own: Files = new Map([...files].filter(([path]) => belongs(path)))
  return own.size > MOST_FILES || [...own.values()].reduce((sum, bytes) => sum + bytes.length, 0) > MOST_BYTES ? null : own
}
const kept = (state: State): History => { const found = state.history(); return found && Array.isArray(found.versions) && typeof found.contents === "object" ? found : NONE }

/** Remembers the files as they are. The same files are one version, whenever they come back. */
export function record({ files, resolution, state }: Reading, at: number, says?: string[]): void {
  const own = resolution.state === "broken" ? null : ours(files)
  if (!own?.size) return
  const { versions, contents } = kept(state), id = folderDigest(own), counted = resolution.state === "ready", last = versions.at(-1)
  if (last?.id === id) { if (counted && !last.counted) state.keep("history", { versions: [...versions.slice(0, -1), { ...last, counted }], contents }); return }
  const next: Version = { id, at, says: says?.length ? says : [versions.length ? "Files were changed without Daychain." : "The files as they were first seen."], counted, files: Object.fromEntries([...own].map(([path, bytes]) => [path, digest(bytes)])) }
  const all = [...versions.filter(item => item.id !== id), next], best = all.findLastIndex(item => item.counted), stays = all.filter((_, index) => index === best || index >= all.length - MOST)
  const used = new Set(stays.flatMap(item => Object.values(item.files))), fresh: History["contents"] = Object.fromEntries([...own.values()].map(bytes => [digest(bytes), Buffer.from(bytes).toString("base64")]))
  state.keep("history", { versions: stays, contents: Object.fromEntries(Object.entries({ ...contents, ...fresh }).filter(([key]) => used.has(key as Digest))) } satisfies History)
}

/** The newest first. */
export async function history(where: Where): Promise<Earlier[]> {
  const { files, state } = await read(where), now = folderDigest(ours(files) ?? new Map())
  return kept(state).versions.map(({ files: _, ...item }) => ({ ...item, now: item.id === now })).reverse()
}

/** The files as they were then, tried out like every other change. Null: as they last counted before now. */
export async function back(where: Where, id: Digest | null): Promise<Result<Tried>> {
  const reading = await read(where), { versions, contents } = kept(reading.state), own = ours(reading.files) ?? new Map(), now = folderDigest(own)
  const wanted = id === null ? versions.findLast(item => item.counted && item.id !== now) : versions.find(item => item.id === id)
  if (!wanted) return no(id === null ? "there is nothing to go back to" : "this machine has no such version of the files", versions.length ? "See what there is with history()." : "Daychain keeps the files from the first change on that it makes or that you say yes to.")
  const bytes = Object.entries(wanted.files).map(([path, key]) => [path, Uint8Array.from(Buffer.from(contents[key] ?? "", "base64")), key] as const), torn = bytes.find(([, content, key]) => digest(content) !== key)
  if (torn) return no("the kept version is damaged", "Take the files back from git or from a backup.", torn[0])
  return tried(reading, where, { ...Object.fromEntries([...own.keys()].map(path => [path, null])), ...Object.fromEntries(bytes.map(([path, content]) => [path, content])) }, [wanted.id === now ? "The files say this already." : `Goes back to the files of ${new Date(wanted.at).toISOString().slice(0, 16).replace("T", " ")} (UTC).`])
}
