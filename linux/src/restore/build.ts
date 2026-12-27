// A whole new data folder out of a backup, beside the present one.

import { mkdirSync, realpathSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { checkDatabase } from "../backup/databases"
import { into } from "../backup/folder"
import { readParcel } from "../backup/parcel"
import { MARK, unbundle } from "../backup/repositories"
import { flushTree, remove } from "../update/files"
import { hold } from "../update/hold"
import { keepCodex, keepKey, putRight } from "./of-server"
import { rehome } from "./rehome"

export type Built = { /** The vault in the backup cannot be opened here. */ keysLost: boolean; /** Projects that lay in a folder of a person that is not here. They are in the factory's own folder now. */ brought: string[] }
/** `final`: the name that the folder gets. `home`: what the service is started with. */
type Lies = { final: string; home: string }

/** `present` is the data that it will take the place of. */
export async function build(parcel: AsyncIterable<Uint8Array>, folder: string, present: string, { final, home }: Lies = { final: basename(folder), home: present }): Promise<Built> {
  remove(folder)
  mkdirSync(folder, { mode: 0o700 })
  try {
    await unpack(parcel, folder)
    const brought = rehome(folder, join(realpathSync(dirname(folder)), final), home)
    putRight(join(folder, "config.json"), join(present, "config.json"))
    const keysLost = keepKey(folder, present)
    keepCodex(folder, present)
    // Before anything can start on it: what happened since the backup is not in it.
    hold(folder, "restored")
    flushTree(folder)
    return { keysLost, brought }
  } catch (error) {
    remove(folder)
    throw error
  }
}

/** Puts the files in place, and opens every database and every repository of it. */
export async function unpack(parcel: AsyncIterable<Uint8Array>, folder: string): Promise<{ databases: string[] }> {
  const databases: string[] = [], repositories: string[] = []
  await readParcel(parcel, into(folder, name => {
    if (name.endsWith(".db")) databases.push(name)
    if (name.endsWith(`/${MARK}/kept.json`)) repositories.push(dirname(dirname(name)))
  }))
  for (const name of databases) checkDatabase(join(folder, name), name)
  for (const name of repositories) unbundle(join(folder, name))
  return { databases }
}
