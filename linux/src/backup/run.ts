// The administrator's side of a backup: a new folder of root's, in which only whole backups have a name.

import { existsSync, mkdirSync, readdirSync, renameSync, statfsSync } from "node:fs"
import { join } from "node:path"
import { secretNames } from "../commands/settings"
import type { BackupMade, Places } from "../contract"
import { flush, flushTree, plainly, remove, writeWhole } from "../update/files"
import type { Hands } from "../update/hands"
import { versionNow } from "../update/programs"
import { into } from "./folder"
import { aboutIn, bytesOf, closeList, FILES, LIST, type Manifest, readFiles, shortOf } from "./manifest"
import { readParcel } from "./parcel"
import type { Look } from "./work"

export type Backup = { where: Places; hands: Hands; now(): number; step(name: string): void }

const SPARE = 64 * 1024 * 1024
export const mb = (bytes: number): string => `${Math.ceil(bytes / 1024 / 1024).toLocaleString("en")} MB`

export async function backup({ where, hands, now, step }: Backup): Promise<BackupMade> {
  const made = now(), name = join(where.backups, new Date(made).toISOString().slice(0, 19).replace("T", "-").replaceAll(":", ""))
  mkdirSync(where.backups, { recursive: true, mode: 0o700 })
  let final = name
  for (let more = 2; existsSync(final); more++) final = `${name}-${more}`
  const half = `${final}.partial`
  // It has no list, so it never was a backup.
  for (const old of readdirSync(where.backups)) if (old.endsWith(".partial")) remove(join(where.backups, old))
  const look = await hands.do<Look>("look"), disk = statfsSync(where.backups), free = disk.bavail * disk.bsize
  if (look.free < look.databases * 2 + SPARE) throw new Error(`There is not enough disk space to copy the factory's data: ${mb(look.databases * 2 + SPARE)} is needed, and ${mb(look.free)} is free.`)
  if (free < look.all * 1.2 + SPARE) throw new Error(`There is not enough disk space for a backup in ${where.backups}: ${mb(look.all * 1.2 + SPARE)} is needed, and ${mb(free)} is free. Remove a backup you no longer need.`)
  try {
    mkdirSync(join(half, FILES), { recursive: true, mode: 0o700 })
    step("folder")
    const files: Manifest["files"] = {}, { parcel, whole } = hands.pack()
    let about: unknown = null
    try { about = await readParcel(parcel, into(join(half, FILES), (file, put) => { files[file] = put; step(`file ${file}`) })) } catch (error) {
      // When the other side stopped, its own sentence says why.
      await whole
      throw error
    }
    await whole
    step("files")
    const list: Manifest = { v: 1, factory: shortOf(where), made, version: versionNow(where), secrets: secretNames(where), files, ...aboutIn(about) }
    await readFiles(half, list)
    step("compared")
    flushTree(half)
    writeWhole(join(half, LIST), JSON.stringify(list))
    closeList(where, half)
    step("list")
    renameSync(half, final)
    flush(where.backups)
    step("named")
    return { folder: final, bytes: bytesOf(list), made, version: list.version, left: list.left ?? [] }
  } catch (error) {
    remove(half)
    throw new Error(plainly(error))
  }
}
