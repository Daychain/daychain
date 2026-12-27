// A release is the program itself with one line behind it, signed by Daychain. The same file is started to install a
// server and given to server:update. Linux does not look at what stands behind a program.

import { createHash, createPrivateKey, createPublicKey, type KeyObject, sign, verify } from "node:crypto"
import { appendFileSync, closeSync, fstatSync, openSync, readSync, truncateSync } from "node:fs"
import { compare } from "../../../factory/src/versions"

export type Release = { v: 1; version: string; /** "linux-arm64" */ system: string; bytes: number; sha256: string }

/** Also the name of a folder, so nothing else may stand in it. */
export const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/
export const newer = (a: string, b: string): boolean => compare(a, b) > 0
/** Larger than any program of ours. Whoever fetches or copies one stops there. */
export const MOST_BYTES = 2 * 1024 * 1024 * 1024
export const thisSystem = `${process.platform}-${process.arch}`

const LINE = /\nDAYCHAIN-RELEASE ([A-Za-z0-9_-]{1,1000})\.([A-Za-z0-9_-]{86})\n$/
const LONGEST = 1200
/** A signature for something else can never pass for one of these. */
const signed = (statement: string): Buffer => Buffer.from(`daychain-release-1\n${statement}`)

/** Reads the line behind a program. Null when there is none. Nothing of it may be believed before `trusted`. */
function readLine(path: string): { statement: string; signature: Buffer; program: number } | null {
  const file = openSync(path, "r")
  try {
    const { size } = fstatSync(file), end = Buffer.alloc(Math.min(LONGEST, size))
    readSync(file, end, 0, end.length, size - end.length)
    const found = LINE.exec(end.toString("latin1"))
    return found && { statement: Buffer.from(found[1]!, "base64url").toString("utf8"), signature: Buffer.from(found[2]!, "base64url"), program: size - found[0].length }
  } finally { closeSync(file) }
}

/**
 * What the signed line says about this file, once the signature and every byte of the program were checked. Throws a sentence.
 * Give it a file that nobody else can change any more, or it may be another one by the time it is used.
 */
export function trusted(path: string, key: string): Release {
  const line = readLine(path)
  if (!line) throw new Error("This file is not a signed release of Daychain. Download it again from where you get Daychain.")
  if (!verify(null, signed(line.statement), publicKey(key), line.signature)) throw new Error("This file was not signed by Daychain, so it is not used. Download it again from where you get Daychain.")
  const release = JSON.parse(line.statement) as Release
  if (release.v !== 1) throw new Error("This release is written in a newer form than this Daychain can read. Install the version before it first.")
  if (!VERSION.test(release.version)) throw new Error("The version in this file cannot be used.")
  if (line.program !== release.bytes || digest(path, release.bytes) !== release.sha256) throw new Error("This file is damaged: it is not the program that was signed. Download it again.")
  return release
}

/** Puts the signed line behind a program. An earlier one is replaced. */
export function seal(path: string, about: Pick<Release, "version" | "system">, key: KeyObject): Release {
  if (!VERSION.test(about.version)) throw new Error(`${JSON.stringify(about.version)} is not a version such as 1.2.0.`)
  const before = readLine(path)
  if (before) truncateSync(path, before.program)
  const file = openSync(path, "r"), bytes = fstatSync(file).size
  closeSync(file)
  const release: Release = { v: 1, version: about.version, system: about.system, bytes, sha256: digest(path, bytes) }, statement = JSON.stringify(release)
  appendFileSync(path, `\nDAYCHAIN-RELEASE ${Buffer.from(statement).toString("base64url")}.${sign(null, signed(statement), key).toString("base64url")}\n`)
  return release
}

export const publicKey = (key: string): KeyObject => createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: key }, format: "jwk" })
/** The form in which RELEASE_KEY is written. */
export const publicHalf = (key: KeyObject): string => createPublicKey(key).export({ format: "jwk" }).x!
export const privateKey = (pem: string): KeyObject => createPrivateKey(pem)

function digest(path: string, bytes: number): string {
  const hash = createHash("sha256"), file = openSync(path, "r"), part = Buffer.alloc(1024 * 1024)
  try {
    for (let at = 0; at < bytes;) {
      const got = readSync(file, part, 0, Math.min(part.length, bytes - at), at)
      if (!got) break
      hash.update(part.subarray(0, got))
      at += got
    }
  } finally { closeSync(file) }
  return hash.digest("hex")
}
