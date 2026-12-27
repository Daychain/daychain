// The word that opens the keys in a copy on another machine. What encrypts the vault is in no copy, so whoever gets hold of one cannot read a key in it,
// and neither can the owner when the machine is gone. So an owner can have a word made: with it the vault's own key is locked into one more file, which
// lies beside the vault and goes into every copy. The word is shown once and is written down nowhere.

import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto"
import { readFileSync } from "node:fs"
import { KEY_BYTES } from "../../../vault/src/sealed"

/** Beside vault.sealed. The rule that keeps vault.key out of a copy (survey.ts) does not mean this one. */
export const WORD_FILE = "vault.word"
type Locked = { v: 1; salt: string; nonce: string; sealed: string; /** Tells whether it still is the key of the vault, and nothing about the key. */ mark: string }

/** Without letters that look like others. 24 of them are more than anybody can try out. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"
const GROUPS = 6, IN_GROUP = 4
export const newWord = (): string => Array.from({ length: GROUPS }, () => Array.from({ length: IN_GROUP }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-")
/** However somebody types it off a piece of paper. */
const plain = (word: string): string => word.toLowerCase().replace(/[^a-z0-9]/g, "")

const keyFrom = (word: string, salt: Buffer): Buffer => scryptSync(plain(word), salt, KEY_BYTES, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
const markOf = (key: Uint8Array): Buffer => createHmac("sha256", key).update("daychain: which key of the vault").digest()
const AAD = Buffer.from("daychain-word-1")

export function lock(key: Uint8Array, word: string): string {
  const salt = randomBytes(16), nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", keyFrom(word, salt), nonce)
  cipher.setAAD(AAD)
  const sealed = Buffer.concat([cipher.update(key), cipher.final(), cipher.getAuthTag()])
  return `${JSON.stringify({ v: 1, salt: salt.toString("base64"), nonce: nonce.toString("base64"), sealed: sealed.toString("base64"), mark: markOf(key).toString("base64") } satisfies Locked)}\n`
}

/** Null when there is no such file. */
export function lockedIn(file: string): Locked | null {
  let text: string
  try { text = readFileSync(file, "utf8") } catch (error) { if ((error as { code?: string }).code === "ENOENT") return null; throw error }
  try {
    const locked = JSON.parse(text) as Locked
    if (locked.v === 1 && [locked.salt, locked.nonce, locked.sealed, locked.mark].every(part => typeof part === "string")) return locked
  } catch { /* Said below. */ }
  throw new Error("The file that the recovery word opens is damaged.")
}
/** Whether the word that made this file still opens what is stored now. */
export const isOf = ({ mark }: Locked, key: Uint8Array): boolean => { const was = Buffer.from(mark, "base64"), is = markOf(key); return was.length === is.length && timingSafeEqual(was, is) }

/** Null when it is not the word. */
export function unlock({ salt, nonce, sealed }: Locked, word: string): Uint8Array | null {
  const whole = Buffer.from(sealed, "base64"), at = Buffer.from(nonce, "base64")
  if (whole.length !== KEY_BYTES + 16 || at.length !== 12) return null
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(word, Buffer.from(salt, "base64")), at, { authTagLength: 16 })
  decipher.setAAD(AAD)
  decipher.setAuthTag(whole.subarray(KEY_BYTES))
  try { return Buffer.concat([decipher.update(whole.subarray(0, KEY_BYTES)), decipher.final()]) } catch { return null }
}
