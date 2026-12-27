// The file with the secrets. It is encrypted as a whole, so a copy of it tells
// nothing, and it is written new each time and then moved into place, so there is
// always one whole file: the one from before or the new one.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs"
import { dirname } from "node:path"
import type { SealedContent } from "../contract"

const MARK = Buffer.from("DCVAULT1")
const NONCE = 12, TAG = 16
export const KEY_BYTES = 32

export const EMPTY: SealedContent = { version: 1, secrets: [] }
export const newKeyBytes = (): Uint8Array => randomBytes(KEY_BYTES)

export function seal(content: SealedContent, key: Uint8Array): Buffer {
  const nonce = randomBytes(NONCE), cipher = createCipheriv("aes-256-gcm", key, nonce)
  cipher.setAAD(MARK)
  return Buffer.concat([MARK, nonce, cipher.update(JSON.stringify(content), "utf8"), cipher.final(), cipher.getAuthTag()])
}

/** Null when this key does not fit, or when anything in the file was changed. The two look the same. */
export function open(bytes: Buffer, key: Uint8Array): SealedContent | null {
  if (key.length !== KEY_BYTES || bytes.length < MARK.length + NONCE + TAG || !bytes.subarray(0, MARK.length).equals(MARK)) return null
  const from = MARK.length + NONCE, to = bytes.length - TAG
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(MARK.length, from), { authTagLength: TAG })
  decipher.setAAD(MARK)
  decipher.setAuthTag(bytes.subarray(to))
  let text: string
  try { text = Buffer.concat([decipher.update(bytes.subarray(from, to)), decipher.final()]).toString("utf8") } catch { return null }
  const content = JSON.parse(text) as SealedContent
  if (content.version !== 1) throw new Error("The vault was written by a newer Daychain. Use that version, or restore a backup.")
  return content
}

/** Null when there is none. */
export function bytesOf(file: string): Buffer | null {
  try { return readFileSync(file) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
    throw error
  }
}

/** Only this user can read it. After this has returned, it survives a power cut. */
export function writeWhole(file: string, bytes: Uint8Array): void {
  const beside = `${file}.new`
  try {
    const out = openSync(beside, "w", 0o600)
    try {
      for (let at = 0; at < bytes.length;) at += writeSync(out, bytes, at)
      fsyncSync(out)
    } finally { closeSync(out) }
    renameSync(beside, file)
  } catch (error) {
    rmSync(beside, { force: true })
    throw error
  }
  const folder = openSync(dirname(file), "r")
  try { fsyncSync(folder) } finally { closeSync(folder) }
}
