// Proof that the program answering on the port is this installation's service.
//
// The desktop app and `daychaind status` hold the owner token. Before either sends it, it asks
// GET /api/health?nonce=N and checks the answer against a secret that only a file in the state
// folder holds (mode 0600, written new on every start). A program that merely took the port
// cannot give that answer, so it never sees the token.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { chmodSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

/** The form of a nonce: long enough to be new every time, plain enough for a query string. */
export const NONCE = /^[A-Za-z0-9_-]{16,64}$/

export const keyFile = (home: string) => join(home, "service.key")

const answer = (key: string, nonce: string) => createHmac("sha256", key).update(nonce).digest("hex")

/** Writes a new secret for this start of the service and returns the function that answers a nonce with it. */
export function startProof(home: string): (nonce: string) => string {
  const key = randomBytes(32).toString("base64url")
  writeFileSync(keyFile(home), key + "\n", { mode: 0o600 })
  chmodSync(keyFile(home), 0o600)
  return nonce => answer(key, nonce)
}

export type Proven =
  /** The service of this state folder answered. */
  | { state: "up"; version: string; protocol: number }
  /** Nothing answered. */
  | { state: "down" }
  /** Something answered, but it could not show that it is this installation's service. */
  | { state: "other" }

/** Asks whatever listens at `url` to prove that it is the service that owns the state folder `home`. Sends no token. */
export async function askProof(url: string, home: string): Promise<Proven> {
  const nonce = randomBytes(24).toString("base64url")
  let health: { ok?: unknown; version?: unknown; protocol?: unknown; proof?: unknown }
  try {
    // A redirect is an answer too, and it is not followed: res.ok is false for it.
    const res = await fetch(`${url}/api/health?nonce=${nonce}`, { signal: AbortSignal.timeout(5000), redirect: "manual" })
    if (!res.ok) return { state: "other" }
    health = (await res.json()) as typeof health
  } catch (e) {
    // A refused or timed-out connection is nothing there. Anything else answered, just not as the service.
    return e instanceof SyntaxError ? { state: "other" } : { state: "down" }
  }
  let key: string
  try {
    key = readFileSync(keyFile(home), "utf8").trim()
  } catch {
    return { state: "other" }
  }
  const expected = Buffer.from(answer(key, nonce))
  const given = Buffer.from(typeof health?.proof === "string" ? health.proof : "")
  if (health?.ok !== true || given.length !== expected.length || !timingSafeEqual(given, expected)) return { state: "other" }
  return { state: "up", version: typeof health.version === "string" ? health.version : "", protocol: typeof health.protocol === "number" ? health.protocol : 0 }
}
