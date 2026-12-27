// A workflow on GitHub shows with a token of GitHub which repository, which file and which branch it is. The token is signed by GitHub, so
// there is no key to store on either side. Whether this workflow may come in is not decided here: an owner did that before.

import type { Reach } from "../webhooks"
import { shortly } from "./where"

const ISSUER = "https://token.actions.githubusercontent.com", KEYS = `${ISSUER}/.well-known/jwks`
const KEEP_MS = 3_600_000, AGAIN_MS = 60_000, LEEWAY = 60
export type Workflow = { repository: string; workflow: string; branch: string | null }
export type Workflows = { of(token: string, audiences: readonly string[]): Promise<Workflow | { wrong: string }> }
type Key = { kid?: string; kty: string; n: string; e: string }

const part = (text: string): Record<string, unknown> | null => { try { const it: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(text, "base64url"))); return typeof it === "object" && it !== null && !Array.isArray(it) ? it as Record<string, unknown> : null } catch { return null } }

export function createWorkflows(o: { reach: Reach; now(): number }): Workflows {
  const used = shortly<true>(KEEP_MS, 5_000, o.now)
  let keys: Key[] = [], read = -Infinity
  async function keyOf(kid: string): Promise<Key | null> {
    const age = o.now() - read, known = keys.find(key => key.kid === kid)
    if (known && age < KEEP_MS) return known
    // A name that nobody knows is no reason to ask GitHub every time.
    if (age < AGAIN_MS) return null
    read = o.now()
    try {
      const answer = await o.reach(KEYS, { method: "GET", headers: { accept: "application/json" }, mostBytes: 100_000, timeoutMs: 5_000 }), said = answer.status === 200 ? JSON.parse(answer.body) as { keys?: unknown } : null
      if (Array.isArray(said?.keys)) keys = said.keys.filter((key): key is Key => typeof key === "object" && key !== null && (key as Key).kty === "RSA")
    } catch { return known ?? null }
    return keys.find(key => key.kid === kid) ?? null
  }
  return {
    async of(token, audiences) {
      const wrong = (says: string): { wrong: string } => ({ wrong: says }), parts = token.split("."), [head, claims] = [part(parts[0] ?? ""), part(parts[1] ?? "")]
      if (parts.length !== 3 || token.length > 10_000 || !head || !claims) return wrong("This is no token of GitHub.")
      // Named here and not taken from the token, otherwise it could choose how it is checked.
      if (head.alg !== "RS256" || typeof head.kid !== "string") return wrong("This token is not signed as GitHub does it.")
      if (claims.iss !== ISSUER) return wrong("This token is not from GitHub.")
      const key = await keyOf(head.kid)
      if (!key) return wrong("GitHub's key for this token is not known. Try again in a minute.")
      let holds = false
      try {
        const own = await crypto.subtle.importKey("jwk", { kty: "RSA", n: key.n, e: key.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"])
        holds = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", own, Buffer.from(parts[2]!, "base64url"), new TextEncoder().encode(`${parts[0]}.${parts[1]}`))
      } catch { /* A key or a signature that is none. */ }
      if (!holds) return wrong("The signature of this token does not hold.")
      const now = o.now() / 1_000, { exp, nbf, aud, jti, repository, workflow_ref: file, ref, ref_type: kind } = claims
      if (typeof exp !== "number" || exp <= now - LEEWAY || (typeof nbf === "number" && nbf > now + LEEWAY)) return wrong("The time of this token is over.")
      if (![aud].flat().some(one => typeof one === "string" && audiences.includes(one))) return wrong(`This token was made for somebody else. Its audience has to be ${audiences[0]}.`)
      if (typeof repository !== "string" || typeof file !== "string") return wrong("This token does not say which workflow it is.")
      const found = /^([^@]+)\/\.github\/workflows\/([^/@]+)@/.exec(file)
      if (!found || found[1]!.toLowerCase() !== repository.toLowerCase()) return wrong("This token does not say which workflow it is.")
      if (typeof jti !== "string" || used.get(jti)) return wrong("This token was used already. A workflow gets a new one each time.")
      used.put(jti, true)
      return { repository, workflow: found[2]!, branch: kind === "branch" && typeof ref === "string" && ref.startsWith("refs/heads/") ? ref.slice(11) : null }
    },
  }
}
