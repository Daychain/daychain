// What a program gets after the person's yes, before its sign-in: a code that travels through the browser. Everybody who can read the address
// bar can read it, so by itself it is worth nothing. It counts once, for a minute, and only together with a value that never left the program.

import type { ProgramSignIns, ShortSignIn } from "../../contract"
import { random, sha256, shortly } from "./where"

const CODE_MS = 60_000, REMEMBER_MS = 10 * 60_000
type Kept = { client: string; back: string; challenge: string; resource: string; program: string; scope: string; made: number; given: string | null }
export type Codes = {
  make(o: Omit<Kept, "made" | "given">): string
  /** The sign-in, or what is wrong. */
  use(o: { code: string; client: string; back: string; verifier: string; resource: string | null }): (ShortSignIn & { scope: string }) | { wrong: string }
}
export function createCodes(o: { now(): number; signIns: Pick<ProgramSignIns, "give" | "end"> }): Codes {
  const kept = shortly<Kept>(REMEMBER_MS, 500, o.now)
  return {
    make(it) { const code = random(); kept.put(sha256(code), { ...it, made: o.now(), given: null }); return code },
    use({ code, client, back, verifier, resource }) {
      const it = kept.get(sha256(code)), wrong = { wrong: "This code does not count. Begin again." }
      if (!it) return wrong
      // It came a second time, so somebody else has read it. Whoever was first is signed out as well.
      if (it.given !== null) { if (it.given) o.signIns.end(it.given); it.given = ""; return wrong }
      // One try. Whatever is wrong with it, it is used up.
      it.given = ""
      if (o.now() - it.made > CODE_MS || it.client !== client || it.back !== back || (resource !== null && resource !== it.resource) || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || sha256(verifier) !== it.challenge) return wrong
      const given = o.signIns.give(it.program, { client, resource: it.resource, renew: true })
      it.given = given.access
      return { ...given, scope: it.scope }
    },
  }
}
