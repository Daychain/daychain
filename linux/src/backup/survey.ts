// What lies in a factory's data folder. Everything counts unless it is named here, so that a new part of the service is
// never left out of a backup because nobody thought of it.

import { existsSync, readdirSync } from "node:fs"
import { basename, dirname, join } from "node:path"

/** A folder that holds this file can be made again: https://bford.info/cachedir/ */
const CACHE = "CACHEDIR.TAG"
/** Beside engine.db: the search index, and the places where steps work while they run. */
const ENGINE = new Set(["context.db", "git", "work", "turns"])
/**
 * On a Mac the folder in which Codex keeps itself (server/src/engines/programs.ts, `codexHome`): the sign-in of a person, records of its own in
 * databases that nobody else may copy, and while it runs links to itself. On a server it lies in the home folder and is in no copy either.
 */
export const OF_CODEX = "codex"
/** The owner's sign-in on a Mac, and the holds, which say something about this moment and this machine. */
const TOP = new Set(["desktop.token", "holds", OF_CODEX])
/** The key beside the locked vault, also half written. With it, whoever gets a backup would have every secret in the vault. */
const KEY = /^vault\/vault\.key(\.|$)/
const JOURNAL = /\.db-(wal|shm|journal)$/

export type Survey = { databases: string[]; /** Folders with a git repository. */ repositories: string[]; files: string[]; links: string[] }

/** All names are relative to `root`, with "/" between the parts. */
export function survey(root: string): Survey {
  const found: Survey = { databases: [], repositories: [], files: [], links: [] }
  const walk = (folder: string): void => {
    const items = readdirSync(join(root, folder), { withFileTypes: true }), names = new Set(items.map(item => item.name))
    if (folder && names.has(CACHE)) return
    if (folder && looksLikeOne(names)) return void found.repositories.push(folder)
    for (const item of items) {
      const name = folder ? `${folder}/${item.name}` : item.name
      if ((!folder && TOP.has(item.name)) || (names.has("engine.db") && ENGINE.has(item.name)) || JOURNAL.test(item.name) || KEY.test(name)) continue
      if (item.isDirectory()) walk(name)
      else if (item.isSymbolicLink()) found.links.push(name)
      else if (item.isFile()) (item.name.endsWith(".db") ? found.databases : found.files).push(name)
    }
  }
  walk("")
  const deep = (name: string) => name.split("/").length
  // The service's own record comes before the engines': it remembers how far it has read theirs, and an engine that knows less than that would never be read again.
  found.databases.sort((a, b) => deep(a) - deep(b) || (a < b ? -1 : 1))
  return found
}

/** By its names alone, whether or not git can read it: elsewhere.ts asks git. */
const looksLikeOne = (names: Set<string>): boolean => names.has(".git") || (names.has("HEAD") && names.has("objects") && names.has("refs"))

/** The folders in which an engine keeps its record. */
export const engines = (databases: string[]): string[] => databases.filter(name => basename(name) === "engine.db").map(dirname)

/** Databases that the next start builds anew. They stay behind when others are put back, and would not fit them. */
export function rebuilt(root: string, databases: string[]): string[] {
  return engines(databases).map(folder => join(folder, "context.db")).filter(name => existsSync(join(root, name)))
}
