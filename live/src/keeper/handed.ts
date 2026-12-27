// Secrets on the server. What a product needs lies in a file in memory that only
// its user can read. For the time after a start of the server, when that memory is
// empty and perhaps no factory runs, there is a sealed copy. Its key comes from
// systemd and is not beside it.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import { chmodSync, chownSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { writeWhole } from "../../../vault/src/sealed"
import type { SecretName } from "../../contract"
import { Stop } from "../words"

export type Secrets = ReadonlyMap<SecretName, string>
export type HandedStore = {
  /** Puts them in memory for one product and gives the folder. Doing it again gives the same folder. */
  put(name: string, secrets: Secrets, user?: { uid: number; gid: number }): string
  take(name: string): void
  seal(name: string, secrets: Secrets): void
  /** Null when there is no copy. */
  open(name: string): Secrets | null
  unseal(name: string): void
}

const NAME = /^[a-z0-9][a-z0-9.-]{0,150}$/, SETTING = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
const MARK = Buffer.from("DCLIVE01"), NONCE = 12, TAG = 16
/** tmpfs and ramfs, as the kernel numbers them. */
const IN_MEMORY = new Set([0x01021994, 0x858458f6])

export function createHanded(o: { home: string; run: string; key: Uint8Array; user: { uid: number; gid: number }; /** Only a test on another system says false. */ inMemory?: boolean }): HandedStore {
  if (o.key.length !== 32) throw new Stop("The key for the sealed copy has to be 32 bytes long.")
  const folder = (name: string) => { if (!NAME.test(name)) throw new Stop("That name cannot be used for a folder."); return join(o.run, "handed", name) }
  const sealed = (name: string) => { folder(name); return join(o.home, "sealed", `${name}.bin`) }
  mkdirSync(join(o.home, "sealed"), { recursive: true, mode: 0o700 })
  return {
    put(name, secrets, user = o.user) {
      const at = folder(name), beside = join(o.run, "handed", ".new")
      if ((o.inMemory ?? true) && !IN_MEMORY.has(statfsSync(o.run).type)) throw new Stop("The folder for secrets is not in memory, so nothing is written there.")
      mkdirSync(at, { recursive: true, mode: 0o755 })
      // The folder above lets nobody else in, whatever the settings of this process are.
      chmodSync(join(o.run, "handed"), 0o700)
      chmodSync(at, 0o755)
      for (const old of readdirSync(at)) if (!secrets.has(old)) rmSync(join(at, old), { force: true })
      for (const [setting, value] of secrets) {
        if (!SETTING.test(setting)) throw new Stop("A secret has a name that a program cannot get as a setting.")
        rmSync(beside, { force: true })
        writeFileSync(beside, value, { mode: 0o400 })
        if (process.getuid?.() !== user.uid) chownSync(beside, user.uid, user.gid)
        renameSync(beside, join(at, setting))
      }
      return at
    },
    take: name => rmSync(folder(name), { recursive: true, force: true }),
    seal(name, secrets) {
      const nonce = randomBytes(NONCE), cipher = createCipheriv("aes-256-gcm", o.key, nonce)
      // The name is part of the seal, so one place cannot be given the file of another.
      cipher.setAAD(Buffer.concat([MARK, Buffer.from(name)]))
      writeWhole(sealed(name), Buffer.concat([MARK, nonce, cipher.update(JSON.stringify([...secrets]), "utf8"), cipher.final(), cipher.getAuthTag()]))
    },
    open(name) {
      if (!existsSync(sealed(name))) return null
      const bytes = readFileSync(sealed(name)), from = MARK.length + NONCE, to = bytes.length - TAG
      try {
        const decipher = createDecipheriv("aes-256-gcm", o.key, bytes.subarray(MARK.length, from), { authTagLength: TAG })
        decipher.setAAD(Buffer.concat([MARK, Buffer.from(name)]))
        decipher.setAuthTag(bytes.subarray(to))
        return new Map(JSON.parse(Buffer.concat([decipher.update(bytes.subarray(from, to)), decipher.final()]).toString("utf8")) as [SecretName, string][])
      } catch { throw new Stop("The sealed copy of the secrets cannot be opened with this server's key. Put the release live again, and the factory hands them over anew.") }
    },
    unseal: name => rmSync(sealed(name), { force: true }),
  }
}
