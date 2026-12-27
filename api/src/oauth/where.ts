// Small things that the pages and the sign-in from outside share: under which address somebody came, and how often.

import type { Inside, Peer } from "../../contract"

const HERE = new Set(["localhost", "127.0.0.1", "[::1]"])
export const isHere = (host: string): boolean => HERE.has(host)
/**
 * The address of the factory as this request used it, without a slash at the end. Only one that the factory knows counts, or this computer
 * itself: what a stranger writes into the Host header never ends up in an answer.
 */
export function addressOf(inside: Pick<Inside, "addresses">, request: Request): string {
  const own = inside.addresses().filter(address => URL.canParse(address)).map(address => new URL(address)), host = request.headers.get("host") ?? new URL(request.url).host
  const came = URL.canParse(`http://${host}`) ? new URL(`http://${host}`) : null, same = came && own.find(one => one.host === host.toLowerCase() || one.host === came.host)
  if (same) return same.origin
  return came && isHere(came.hostname) ? came.origin : own[0]?.origin ?? new URL(request.url).origin
}
/** Whether a page of the factory itself sent this. A program sends no Origin and has no business here. */
export function fromOwnPage(inside: Pick<Inside, "addresses">, request: Request): boolean {
  const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site")
  return origin === addressOf(inside, request) && (site === null || site === "same-origin") && /^application\/json\b/.test(request.headers.get("content-type") ?? "")
}

/** At most `most` in a minute from one address. False: too many. */
export function limiter(most: number, now: () => number): (peer: Pick<Peer, "from">) => boolean {
  const seen = new Map<string, number[]>()
  return ({ from }) => {
    const at = now(), recent = (seen.get(from) ?? []).filter(then => at - then < 60_000)
    if (seen.size > 5_000) for (const [key, times] of seen) if (times.every(then => at - then >= 60_000)) seen.delete(key)
    if (recent.length >= most) { seen.set(from, recent); return false }
    recent.push(at); seen.set(from, recent)
    return true
  }
}
/** Something that is kept for a short while and never for more than so many. */
export function shortly<T>(ms: number, most: number, now: () => number): { put(key: string, value: T): void; get(key: string): T | null; take(key: string): T | null } {
  const kept = new Map<string, { value: T; ends: number }>()
  const get = (key: string): T | null => { const it = kept.get(key); if (!it) return null; if (it.ends <= now()) { kept.delete(key); return null } return it.value }
  return {
    get, take(key) { const it = get(key); kept.delete(key); return it },
    put(key, value) { for (const [old, it] of kept) { if (kept.size < most && it.ends > now()) break; kept.delete(old) } kept.set(key, { value, ends: now() + ms }) },
  }
}
export const random = (): string => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url")
export const sha256 = (text: string): string => new Bun.CryptoHasher("sha256").update(text).digest("base64url")
