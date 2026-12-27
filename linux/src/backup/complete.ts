// Everything the copied record speaks of has to be in the same backup. This is the only place here that knows tables of the
// engine (engine/src/core/schema.ts); a change to these two has to come with a change here, and linux/test/exchange/engine.test.ts then fails.

import { Database } from "bun:sqlite"
import { basename, join, resolve } from "node:path"
import type { Row } from "./elsewhere"
import type { LeftOut } from "./manifest"
import type { Put } from "./parcel"
import { missing } from "./repositories"
import { engines } from "./survey"

export type Copied = { /** Where the copied databases are. */ root: string; databases: string[]; live: string; /** By their names in it, or with their whole path. */ repositories: string[]; sent: Map<string, Put>; /** Whose record lies in which folder of an engine. */ records?: Map<string, Row>; /** The projects of which no commits come along, by their id. That is written into the list. */ left?: string[] }

/** Throws when something is missing that nobody has said a word about. Gives the projects whose own people threw finished work away. */
export function complete({ root, databases, live, repositories, sent, records, left = [] }: Copied): LeftOut[] {
  const tidied: LeftOut[] = []
  for (const engine of engines(databases)) {
    const db = new Database(join(root, engine, "engine.db"), { readonly: true })
    try {
      for (const { run, file, sha256 } of db.query("SELECT run, file, sha256 FROM evidence").all() as { run: string; file: string; sha256: string }[]) {
        const name = join(engine, "evidence", run, file)
        if (sent.get(name)?.sha256 !== sha256) throw new Error(`The proof ${name} is missing or was changed, so this would not be a whole backup.`)
      }
      let commits = (db.query("SELECT commit_id AS id FROM task WHERE commit_id IS NOT NULL").all() as { id: string }[]).map(row => row.id)
      for (const name of repositories) if (commits.length) commits = missing(resolve(live, name), commits)
      const of = records?.get(basename(engine))
      if (!commits.length || (of && left.includes(of.id))) continue
      // The record of a project that is not here any more, or of one that nobody can name: then it may be of one that lies with a person, or was left out.
      if (!of && (left.length || [...records?.values() ?? []].some(({ ours }) => !ours))) continue
      // The folder of a person is theirs. With a branch that they deleted, the work on it is gone there too, and no copy can bring it.
      if (of && !of.ours) tidied.push({ id: of.id, name: of.name, why: "tidied" })
      else throw new Error(`Finished work${of ? ` of ${of.name}` : ""} (${commits[0]!.slice(0, 10)}) is on no branch of the projects that come along, so this would not be a whole backup.`)
    } finally { db.close() }
  }
  return tidied
}
