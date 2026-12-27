// The copies that there are: which of them were opened after they were made, and which go when there are more than the owner wants to keep.

import { existsSync, lstatSync, readdirSync, readFileSync, renameSync } from "node:fs"
import { join } from "node:path"
import type { Places } from "../contract"
import { newer } from "../program/release"
import { flush, remove, writeWhole } from "../update/files"
import type { Hands } from "../update/hands"
import { versionNow } from "../update/programs"
import { COMPUTER } from "../update/way-back"
import type { Tried } from "../restore/try"
import { bytesOf, isOurs, type LeftOut, readFiles, readManifest, shortOf, type Who } from "./manifest"
import { MARK as REPOSITORY } from "./repositories"
import { mb } from "./run"
import type { Look } from "./work"

/** `id` is the name of its folder. `opened`: when it was last put together and opened. `wrong`: what was found then instead. The rest is not there in what an older version wrote down. */
export type Copy = {
  id: string; made: number; bytes: number; version: string; opened: number | null; wrong: string | null
  /** It did open once, so it was whole when it was made. */
  once?: boolean
  /** The short name of the factory on its server, or COMPUTER. */
  factory?: string
  who?: Who
  left?: LeftOut[]
  /** The projects whose branches are in it, by their id. */
  holds?: string[]
  /** This machine wrote the list, and nobody has changed it since. */
  ours?: boolean
}

/** Beside the list, which is never written again. */
const MARK = "opened.json"
export const COPY = /^\d{4}-\d{2}-\d{2}-\d{6}(-\d{1,3})?$/
const SPARE = 64 * 1024 * 1024
const DAY = 24 * 3_600_000
/** No good copy that is younger goes by itself, however many there are. Otherwise a few new ones, of whatever is there then, would be enough to be rid of all from before. */
export const YOUNG = 3 * DAY
/** Clocks differ a little. What is dated later than this was made while a clock was wrong. */
const AHEAD = 10 * 60_000
export const isAhead = ({ made }: Pick<Copy, "made">, now: number): boolean => made > now + AHEAD

/** The newest first. What has no list, or a damaged one, is no copy. */
export function copiesIn(where: Pick<Places, "backups" | "admin">): Copy[] {
  const { backups: folder } = where
  if (!existsSync(folder)) return []
  return readdirSync(folder).filter(name => COPY.test(name)).flatMap((id): Copy[] => {
    try {
      const at = join(folder, id), list = readManifest(at), { opened = null, wrong = null, once } = markOf(at), { made, version, factory, who, left } = list
      return [{ id, made, bytes: bytesOf(list), version, opened, wrong, once: once === true || opened !== null, factory, ...(who ? { who } : {}), left: left ?? [], holds: Object.keys(list.files).flatMap(name => PROJECT.exec(name)?.[1] ?? []), ours: isOurs(where as Places, at) }]
    } catch { return [] }
  }).sort((a, b) => b.made - a.made || (a.id < b.id ? 1 : -1))
}
const PROJECT = new RegExp(`^(?:projects|elsewhere)/([^/]+)/${REPOSITORY.replaceAll(".", "\\.")}/kept\\.json$`)
type Mark = { opened: number | null; wrong: string | null; once?: boolean }
function markOf(folder: string): Partial<Mark> {
  const file = join(folder, MARK)
  try { return lstatSync(file).isFile() ? JSON.parse(readFileSync(file, "utf8")) as Mark : {} } catch { return {} }
}
const mark = (folder: string, said: Mark): void => { try { writeWhole(join(folder, MARK), JSON.stringify(said)) } catch { /* A disk that takes no changes any more is no reason to doubt the copy. */ } }

/** Why this copy can never be put back here as it is, whatever is in it. Null: it can. Asked before anything is opened or stopped, because nothing of it is wrong. */
export const notHere = (copy: Pick<Copy, "factory" | "version">, where: Places): string | null => notFor(copy, shortOf(where), versionNow(where))
/** The same for a service, which knows its own short name and version. */
export function notFor({ factory, version }: Pick<Copy, "factory" | "version">, short: string, now: string): string | null {
  if (factory !== undefined && factory !== short) {
    if (factory === COMPUTER) return "This copy was made on a computer. Moving a factory from a computer to a server is not possible yet."
    if (short === COMPUTER) return "This copy was made on a server. Moving a factory from a server to a computer is not possible yet."
    return `This is a backup of the factory "${factory}". It can only be put back into a factory with that short name, because its settings are in it.`
  }
  return newer(version, now) ? `This copy is from Daychain ${version}, and this factory runs ${now}, which cannot read it. Update the factory first, then it can be put back.` : null
}

/** Reads every byte of it, puts it together beside the data and opens everything. Throws what is wrong, and remembers it when it is the copy that is wrong. */
export async function openCopy({ where, hands, now }: { where: Places; hands: Hands; now(): number }, id: string): Promise<Tried & { ours: boolean }> {
  const folder = folderOf(where.backups, id), list = readManifest(folder), needed = bytesOf(list) * 1.5 + SPARE, not = notHere(list, where)
  if (not) throw new Error(not)
  const { free } = await hands.do<Look>("look")
  if (free < needed) throw new NoRoom(`There is not enough disk space to try the copy out: ${mb(needed)} is needed for a moment, and ${mb(free)} is free.`)
  const line = (value: object): Uint8Array => Buffer.from(`${JSON.stringify(value)}\n`)
  try {
    const tried = await hands.try(async send => {
      await readFiles(folder, list, async (name, bytes) => { await send(line({ name, bytes })); return send })
      await send(line({ end: true }))
    })
    mark(folder, { opened: now(), wrong: null, once: true })
    return { ...tried, ours: isOurs(where, folder) }
  } catch (error) {
    const wrong = await isWrong(where, folder, (error as Error).message)
    if (wrong) mark(folder, { opened: null, wrong, once: markOf(folder).once === true || typeof markOf(folder).opened === "number" })
    throw error
  }
}
/**
 * What is wrong with the copy itself, or null. On a server it is opened by the factory's own user. Whoever has taken over the factory could have that
 * fail each time, and every copy would be called damaged, and go. So there only the administrator's own comparison of every byte counts.
 */
async function isWrong(where: Places, folder: string, said: string): Promise<string | null> {
  if (where.service) return await readFiles(folder, readManifest(folder)).then(() => null, (error: Error) => error.message)
  // A full disk or a process that was ended says nothing about the copy.
  return /The disk (is|takes)|was ended|has ended|still busy/.test(said) ? null : said
}
/** The copy may be good: there was only no place to open it. */
export class NoRoom extends Error {}

export function folderOf(backups: string, id: string): string {
  const folder = join(backups, id)
  if (!COPY.test(id) || !existsSync(folder)) throw new Error(`There is no copy ${id} in ${backups}.`)
  return folder
}
export function removeCopy(backups: string, id: string): void {
  const folder = folderOf(backups, id), going = `${folder}.partial`
  // Without its name it is no copy any more, also when this is interrupted halfway.
  renameSync(folder, going)
  flush(backups)
  remove(going)
}

/** Those that never opened. One stays, for whoever wants to look at it, until the next is made: with a fault that comes again each time they would fill the disk. */
export const neverWhole = (copies: Copy[]): string[] => copies.filter(({ wrong, once }) => wrong && !once).map(({ id }) => id)

/**
 * Which ones go so that the newest of each of the last `days` that have one is left. By days and not by number, so that nobody pushes out the old ones by
 * making many new ones. What always stays: everything of the last three days, the last one that opened, and for each project that is missing in the
 * newest the last copy that has it. One that is dated later than now stays too. Nobody can tell whether its clock was wrong or this one is, and with
 * the clock of this machine set back every copy would look like that.
 */
export function tooMany(copies: Copy[], days: number, now: number): string[] {
  const good = copies.filter(({ wrong }) => !wrong), past = good.filter(copy => !isAhead(copy, now)), stay = new Set(good.filter(({ made }) => made >= now - YOUNG).map(({ id }) => id)), seen = new Set<number>()
  for (const { id, made } of past) {
    const day = Math.floor(made / DAY)
    if (!seen.has(day) && seen.size < Math.max(1, days)) stay.add(id)
    seen.add(day)
  }
  const opened = good.find(({ opened }) => opened !== null)
  if (opened) stay.add(opened.id)
  for (const { id, why } of past[0]?.left ?? []) { const last = why === "tidied" ? undefined : good.find(({ holds }) => holds?.includes(id)); if (last) stay.add(last.id) }
  const broken = neverWhole(copies).slice(1)
  // One that was whole once and is damaged now stays until there are enough good ones that are newer: somebody may want to look at it.
  return copies.filter(({ id, made, wrong, once }) => (wrong ? broken.includes(id) || (once === true && good.filter(other => other.made > made).length >= days) : !stay.has(id))).map(({ id }) => id)
}
