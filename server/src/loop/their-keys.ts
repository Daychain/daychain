// The key that another service made for itself and signs with. Only the key itself can check a signature, so no digest of it will do. It lies in the file of
// what is signed with (api.secrets.json), sealed with the key of the vault. That one is in no copy (linux/src/backup/survey.ts), so whoever finds a copy has
// nothing, and the recovery word of the vault opens this as well.

import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto"
import { existsSync, linkSync, mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { KeyPlace } from "../../../vault/contract"
import { EMPTY, newKeyBytes, seal, writeWhole } from "../../../vault/src/sealed"

const MARK = "sealed:1:", NONCE = 12, TAG = 16

export type Sealer = {
  /** `name`: what it is kept under. What is sealed for one name does not open under another. */
  seal(value: string, name: string): Promise<string>
  /** Null when what opens it is not on this computer. `old`: it was sealed with the key from before, and has to be sealed again. */
  open(sealed: string, name: string): Promise<{ value: string; old: boolean } | null>
}
/** What is not was written by a version before this one, as it was given. */
export const isSealed = (stored: string): boolean => stored.startsWith(MARK)

/** `folder` and `place`: those of the vault. `hide`: from then on a value is in no line of the log. */
export function sealerIn(folder: string, place: () => KeyPlace, hide: (value: string) => void): Sealer {
  const own = (key: Uint8Array): Buffer => createHmac("sha256", key).update("daychain: the key of another service").digest()

  /** The key of the vault, which is made when nothing was ever stored there. */
  async function key(): Promise<Uint8Array> {
    const at = place()
    let found = await at.read()
    if (!found) {
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      // The vault may make one at the same moment. Then that one is it.
      await at.write(newKeyBytes()).catch(async error => { if (!(await at.read())) throw error })
      found = await at.read()
      if (!found) throw new Error("The key of the vault could not be stored.")
    }
    vaultThere(found)
    return found
  }
  /** A restore keeps the key, and the recovery word opens it, only where a vault lies (linux/src/restore/of-server.ts). So there is one, if need be empty. */
  function vaultThere(key: Uint8Array): void {
    const file = join(folder, "vault.sealed")
    if (existsSync(file)) return
    const beside = join(folder, `vault.sealed.${randomBytes(6).toString("hex")}`)
    try {
      writeWhole(beside, seal(EMPTY, key))
      // A link fails when the vault has written its own meanwhile. Moving a file there would take its place.
      linkSync(beside, file)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    } finally { rmSync(beside, { force: true }) }
  }
  function unseal(bytes: Buffer, key: Uint8Array, name: string): string | null {
    if (bytes.length < NONCE + TAG) return null
    const decipher = createDecipheriv("aes-256-gcm", own(key), bytes.subarray(0, NONCE), { authTagLength: TAG })
    decipher.setAAD(Buffer.from(name))
    decipher.setAuthTag(bytes.subarray(-TAG))
    try { return Buffer.concat([decipher.update(bytes.subarray(NONCE, -TAG)), decipher.final()]).toString("utf8") } catch { return null }
  }

  return {
    async seal(value, name) {
      hide(value)
      const nonce = randomBytes(NONCE), cipher = createCipheriv("aes-256-gcm", own(await key()), nonce, { authTagLength: TAG })
      cipher.setAAD(Buffer.from(name))
      const sealed = Buffer.concat([cipher.update(value, "utf8"), cipher.final()])
      return `${MARK}${Buffer.concat([nonce, sealed, cipher.getAuthTag()]).toString("base64")}`
    },
    async open(stored, name) {
      const at = place(), bytes = Buffer.from(stored.slice(MARK.length), "base64"), present = await at.read()
      let value = present && unseal(bytes, present, name), old = false
      if (value === null) {
        const before = await at.old?.()
        value = before ? unseal(bytes, before, name) : null
        old = true
      }
      if (value === null) return null
      hide(value)
      return { value, old }
    },
  }
}
