// What a factory is known by: a key of its own, made once. Its address, its certificate and its name may change, the key never does, and a copy
// without the key is another factory. It signs a fresh random value before anybody sends it a secret.

import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject, randomUUID, sign } from "node:crypto"
import { existsSync, linkSync, lstatSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { FACTORY_KEY, type Identity, identityText, PROTOCOLS } from "../../../shell/connect/contract/client-contract"
import { no } from "../no"
import type { FactoryIdentity, Settings } from "../parts"
import type { Handlers } from "../../../api/contract"

export const keyFile = (home: string): string => join(home, "factory.key")
/** Set by a move, for good: this copy never works again and says so to every app. */
export const movedMark = (home: string): string => join(home, "holds", "moved")
export const isMoved = (home: string): boolean => existsSync(movedMark(home))

/** The key of the factory in this folder. Made when there is none; one that others can read is refused, because then somebody may have a copy. */
export function factoryKey(home: string): FactoryIdentity {
  const file = keyFile(home)
  if (!existsSync(file)) {
    const fresh = `${file}.${randomUUID()}`
    try {
      writeFileSync(fresh, generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" })
      // A link does not replace a key that somebody else made in the same moment, as moving the file would.
      try { linkSync(fresh, file) } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error }
    } finally {
      rmSync(fresh, { force: true })
    }
  }
  const found = lstatSync(file)
  if (!found.isFile() || (found.mode & 0o077) !== 0 || found.uid !== process.getuid!()) throw new Error(`${file} must be a file that only this user can read (mode 0600). The factory is known by it, so it does not start with one that others may have.`)
  let secret: KeyObject
  try { secret = createPrivateKey(readFileSync(file)) } catch { throw new Error(`${file} is not a key. Put it back from a backup: a new key would make this another factory for every app.`) }
  const key = secret.asymmetricKeyType === "ed25519" ? createPublicKey(secret).export({ format: "jwk" }).x! : ""
  if (!FACTORY_KEY.test(key)) throw new Error(`${file} is not an Ed25519 key.`)
  return { key, sign: text => sign(null, Buffer.from(text), secret).toString("base64url") }
}
export const openIdentity = factoryKey

const NONCE = /^[A-Za-z0-9_-]{43}$/
/** The signed answer to a fresh random value. `tls` is null: the service itself holds no certificate, a proxy or the private network does. */
export function answerIdentity(identity: FactoryIdentity, nonce: unknown, moved: boolean): Identity {
  if (typeof nonce !== "string" || !NONCE.test(nonce)) return no("wrong", "The nonce must be 32 random bytes in base64url.", { at: "nonce" })
  const said = { key: identity.key, protocol: PROTOCOLS, tls: null, moved }
  return { ...said, signature: identity.sign(identityText(nonce, said)) }
}

/** `rename` writes the name where the other settings of the service stand. */
export function identityHandlers(o: { identity: FactoryIdentity; home: string; change(to: Partial<Settings>): unknown }): Handlers {
  return {
    "factory.identity": {
      async run({ nonce }) {
        const { key, signature, tls, moved, protocol } = answerIdentity(o.identity, nonce, isMoved(o.home))
        // The signature is also over the protocols, so whoever checks it has to know them.
        return { key, signature, tls, moved, protocol } as { key: string; signature: string; tls: string | null; moved: boolean }
      },
    },
    "factory.rename": {
      async run({ name }) {
        const clean = name.trim()
        o.change({ name: clean })
        return { name: clean }
      },
      would: async ({ name }) => ({ would: [`The factory is called "${name.trim()}" for everybody.`], possible: true, costs: null, files: [] }),
    },
  }
}
