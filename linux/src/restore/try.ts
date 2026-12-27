// Whether a copy really opens: it is put together in a folder of its own, as if it were to take the place of the data, and the service's own parts open
// everything in it. A copy of which only the bytes are right can still be one that nobody can start.

import { mkdirSync } from "node:fs"
import { basename, join } from "node:path"
import { openApiStore } from "../../../api/src/store"
import { openStore as openEngine } from "../../../engine/src/core/store"
import { openServiceDb } from "../../../server/src/projects/db"
import { openStore } from "../../../server/src/store"
import { openRecord } from "../../../vault/src/record"
import { bytesOf } from "../../../vault/src/sealed"
import { WORD_FILE } from "../backup/word"
import { remove } from "../update/files"
import { unpack } from "./build"

export type Tried = { /** The keys that were stored in the app: there are none, only this machine opens them, or a word that an owner has does it on another one too. */ keys: "none" | "only-here" | "with-word" }

type Openers = Record<string, (file: string) => { close(): void }>
const openers: Openers = {
  "control.db": openStore, "api.db": openApiStore, "service.db": openServiceDb, "engine.db": file => openEngine(file, Date.now), "vault-record.db": file => openRecord(file, Date.now),
}

export async function tryOut(parcel: AsyncIterable<Uint8Array>, folder: string, open: Openers = openers): Promise<Tried> {
  remove(folder)
  mkdirSync(folder, { mode: 0o700 })
  try {
    const { databases } = await unpack(parcel, folder)
    for (const name of databases) {
      const one = Object.hasOwn(open, basename(name)) ? open[basename(name)]! : null
      try { one?.(join(folder, name)).close() } catch (error) { throw new Error(`${name} in this copy does not open: ${(error as Error).message.replaceAll(`${folder}/`, "")}`) }
    }
    const sealed = bytesOf(join(folder, "vault/vault.sealed"))
    if (sealed && sealed.subarray(0, 8).toString("latin1") !== "DCVAULT1") throw new Error("The vault with the keys in this copy is damaged.")
    return { keys: !sealed ? "none" : bytesOf(join(folder, "vault", WORD_FILE)) ? "with-word" : "only-here" }
  } finally { remove(folder) }
}
