// What `daychain connect` did in other programs, so that it can be taken back, and so that it never takes something for its own that is not.

import { join } from "node:path"
import type { Json } from "../../../api/operations"
import { clientHome, type Env, readPrivate, withLock, writePrivate } from "../files"
import { Trouble } from "../trouble"
import type { Splice } from "./files"

/** What was done, as it has to be known for taking it back. */
export type Edit = {
  did: "edit"; file: string
  /** Only the place that changed is kept, because the rest of the file can hold keys. Null: it took the place of an older entry of ours. */
  splice: Splice | null
  /** Folders that were not there before. Null: the file was there. */
  made: string[] | null
  /** In a JSON file: where the entry stands. Otherwise it is a block. */
  path: string[] | null
  /** What we wrote there. Whatever stands there later and is not this was changed by somebody, and is theirs. */
  entry?: Json; lines?: string[]
  /** The project that the file belongs to. */
  root?: string
}
export type Done =
  | { did: "put"; folder: string }
  | { did: "run"; undo: string[] }
  | Edit
  /** The entry was there, for another program that reads the same file. The last of them takes it away. */
  | { did: "uses"; file: string; path: string[] | null }
  | { did: "person"; says: string }
export type Link = { id: string; scope: "me" | "project"; folder: string | null; at: number; done: Done[] }
type Linked = { v: 1; links: Link[] }

const file = (env: Env): string => join(clientHome(env), "connected.json")
export function links(env: Env): Link[] {
  const text = readPrivate(file(env))
  if (text === null) return []
  try { const found = JSON.parse(text) as Linked; if (found.v === 1 && Array.isArray(found.links)) return found.links } catch {}
  throw new Trouble(`${file(env)} is damaged, or a newer Daychain wrote it.`, "It says what was changed in other programs. Move it away to begin anew. Then those changes have to be taken back by hand.")
}
export const same = (a: Pick<Link, "id" | "scope" | "folder">, b: Pick<Link, "id" | "scope" | "folder">): boolean => a.id === b.id && a.scope === b.scope && a.folder === b.folder
export const linkOf = (env: Env, what: Pick<Link, "id" | "scope" | "folder">): Link | null => links(env).find(it => same(it, what)) ?? null
export const keep = (env: Env, link: Link): Promise<void> => withLock(file(env), () => {
  const others = links(env).filter(it => !same(it, link))
  writePrivate(file(env), `${JSON.stringify({ v: 1, links: link.done.length ? [...others, link] : others } satisfies Linked, null, 2)}\n`)
})

const at = (it: { file: string; path: string[] | null }): string => JSON.stringify([it.file, it.path])
const isAt = (done: Done, place: { file: string; path: string[] | null }): done is Extract<Done, { file: string }> => (done.did === "edit" || done.did === "uses") && at(done) === at(place)
/** Every link that rests on this entry. */
export const usersOf = (env: Env, place: { file: string; path: string[] | null }): Link[] => links(env).filter(link => link.done.some(done => isAt(done, place)))
/** What is known of how this entry came to be there. */
export const editOf = (env: Env, place: { file: string; path: string[] | null }): Edit | null => links(env).flatMap(link => link.done).find((done): done is Edit => done.did === "edit" && isAt(done, place)) ?? null
/** From now on this link is the one that takes the entry away. */
export const handOn = (env: Env, link: Link, edit: Edit | null, place: { file: string; path: string[] | null }): Promise<void> => keep(env, { ...link, done: link.done.map(done => (isAt(done, place) ? edit ?? { did: "uses" as const, file: place.file, path: place.path } : done)) })
