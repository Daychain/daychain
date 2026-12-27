// Codes and secrets that let somebody in once. Shown once, kept only as SHA-256.

import { createHash, randomBytes, randomInt } from "node:crypto"
import { CODE_LETTERS, readCode, readInvite } from "../../../shell/connect/contract/client-contract"

export const digest = (text: string): string => createHash("sha256").update(text).digest("hex")
const letters = (count: number): string => Array.from({ length: count }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("")

export const newInviteId = (): string => letters(4)
export const newSecret = (form: "code" | "link"): string => (form === "code" ? letters(8) : randomBytes(16).toString("base64url"))
/** As a person reads it aloud: AB3D-K7QM-2XWP. */
export const asCode = (invite: string, secret: string): string => `${invite}-${secret.slice(0, 4)}-${secret.slice(4)}`
/** The name of the invite goes into the digest, so that the secret of one opens no other. */
export const inviteHash = (invite: string, secret: string): string => digest(`${invite}:${secret}`)

/** An address without its last slash, a factory key, an invite. What follows "#" is sent to no server. */
export const asLink = (address: string, key: string, invite: string, secret: string): string => `${address}/join#v=1&f=${key}&i=${invite}&s=${secret}`

/** What a person typed or pasted: a code of twelve letters or the whole link. Null when it is neither. */
export function readWayIn(typed: string): { invite: string; secret: string } | null {
  const code = readCode(typed)
  if (code) return code
  const link = readInvite(typed)
  return link && { invite: link.invite, secret: link.secret }
}
