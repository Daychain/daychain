// The settings in a backup, put right for the server that it comes to. Some of them say how the factory lies on its server, and how it is reached
// there. After a move those of the old server would lead nowhere, or let more in than here.

import { chmodSync, copyFileSync, lstatSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { bytesOf, open } from "../../../vault/src/sealed"
import { OF_CODEX } from "../backup/survey"
import { writeWhole } from "../update/files"

const OF_SERVER = ["door", "admin", "port", "bind", "hosts", "address", "localSignIn", "computersMb", "copiesIn"]
/** A pipe or a link in the place of a file would hold this up, or lead somewhere else. */
const isFile = (file: string): boolean => lstatSync(file, { throwIfNoEntry: false })?.isFile() ?? false
const read = (file: string): Record<string, unknown> | null => {
  if (!isFile(file)) return null
  try { const found: unknown = JSON.parse(readFileSync(file, "utf8")); return typeof found === "object" && found && !Array.isArray(found) ? found as Record<string, unknown> : null } catch { return null }
}

/** Damaged settings here are perhaps the reason for the backup: then its own stay as they are. */
export function putRight(restored: string, present: string): void {
  const here = read(present), then = read(restored)
  if (!here || !then) return
  writeWhole(restored, `${JSON.stringify({ ...Object.fromEntries(Object.entries(then).filter(([name]) => !OF_SERVER.includes(name))), ...Object.fromEntries(OF_SERVER.filter(name => name in here).map(name => [name, here[name]])) }, null, 2)}\n`)
}

/** The key of the vault is in no backup, so the one of this server stays. True when it does not open the vault that came back: its secrets are lost. */
export function keepKey(restored: string, present: string): boolean {
  const sealed = bytesOf(join(restored, "vault/vault.sealed")), key = join(present, "vault/vault.key")
  if (!sealed) return false
  // A vault here without a key beside it gets its key from systemd, where this program cannot see it.
  if (!isFile(key)) return !isFile(join(present, "vault/vault.sealed"))
  copyFileSync(key, join(restored, "vault/vault.key"))
  try { return open(sealed, readFileSync(key)) === null } catch { return true }
}

/** Who signed in to Codex on this computer stays signed in. The rest of its folder it makes again. */
export function keepCodex(restored: string, present: string): void {
  const now = join(present, OF_CODEX, "auth.json"), then = join(restored, OF_CODEX)
  if (!isFile(now)) return
  mkdirSync(then, { recursive: true, mode: 0o700 })
  copyFileSync(now, join(then, "auth.json"))
  chmodSync(join(then, "auth.json"), 0o600)
}
