// Which programs come to be let in from outside, and where a person is sent back to afterwards. Two kinds, and nothing about either is stored:
//
//   a document   the id is an https address, and what stands there describes the program. Its owner is whoever owns that address
//   registered   for clients that do not know that yet. The id contains the whole description. Anybody can write anything into it, exactly as
//                with a registration that is stored, so nothing is lost by not storing it, and nobody can fill a table
//
// A name is only what somebody says. What counts is the address that the answer goes back to, so the person always sees that one as well.

import type { Program } from "../../contract"
import type { Reach } from "../webhooks"
import { cut, line } from "../words"
import { isHere, shortly } from "./where"

export type OutsideClient = { id: string; name: string; /** The host of the document. Null: nobody vouches for the name. */ at: string | null; backs: string[]; kind: Program["kind"] }
export type Clients = {
  /** The program, or what is wrong with it. */
  of(id: string): Promise<OutsideClient | { wrong: string }>
  register(said: unknown): OutsideClient | { wrong: string }
}
const MOST = 5_000, WAIT_MS = 5_000, KEEP_MS = 10 * 60_000
/** A name for the address bar that would do something in our own page, or anywhere on the computer, instead of going back to a program. */
const NEVER = new Set(["javascript:", "data:", "vbscript:", "file:", "blob:", "filesystem:", "about:", "view-source:", "ws:", "wss:", "ftp:", "mailto:", "tel:", "sms:"])

/** Null when somebody may be sent there. */
export function wrongBack(address: unknown): string | null {
  if (typeof address !== "string" || address.length > 500 || !URL.canParse(address) || /[\s\u0000-\u001f\\]/.test(address)) return "An address to go back to is not valid."
  const url = new URL(address)
  if (address.includes("#")) return "An address to go back to cannot have a # in it."
  if (url.username || url.password) return "An address to go back to cannot have a name in it."
  if (url.protocol === "https:") return null
  if (url.protocol === "http:") return isHere(url.hostname) ? null : "Without https, one can only go back to this computer."
  return NEVER.has(url.protocol) || !address.slice(url.protocol.length).startsWith("//") ? `Nobody is sent to an address that begins with ${cut(url.protocol, 30)}` : null
}
/** The very same address. On this computer any port, because a program takes the one that is free. */
export const backFits = (client: Pick<OutsideClient, "backs">, back: string): boolean => wrongBack(back) === null && client.backs.some(one => {
  if (one === back) return true
  const a = new URL(one), b = new URL(back)
  if (a.protocol !== "http:" || b.protocol !== "http:" || !isHere(a.hostname) || a.hostname !== b.hostname) return false
  a.port = ""; b.port = ""
  return a.href === b.href
})
/** Where that is, for a person. */
export const whereTo = (back: string): string => { const url = new URL(back); return url.protocol === "https:" ? url.host : url.protocol === "http:" ? "a program on your computer" : `an app that opens ${url.protocol}//` }

/** What both kinds have to say. */
function read(said: unknown, id: (name: string, backs: string[]) => string, at: string | null): OutsideClient | { wrong: string } {
  if (typeof said !== "object" || said === null || Array.isArray(said)) return { wrong: "The description of this program cannot be read." }
  const { client_name: name, redirect_uris: backs, token_endpoint_auth_method: how, client_secret: secret } = said as Record<string, unknown>
  if (!Array.isArray(backs) || backs.length === 0 || backs.length > 20) return { wrong: "The description of this program names no address to go back to." }
  for (const back of backs) { const wrong = wrongBack(back); if (wrong) return { wrong } }
  // It has shown nothing that only it knows, so it must not look as if it had.
  if (secret !== undefined || (at !== null && how !== undefined && how !== "none")) return { wrong: "This program wants to sign in with a secret or a key of its own. That is not known here." }
  const called = cut(line(typeof name === "string" ? name : ""), 60) || (at ?? "A program without a name")
  return { id: id(called, backs as string[]), name: called, at, backs: backs as string[], kind: "agent" }
}
const MARK = "r1."
const registered = (name: string, backs: string[]): string => MARK + Buffer.from(JSON.stringify([name, ...backs])).toString("base64url")

export function createClients(o: { reach: Reach; now(): number }): Clients {
  const kept = shortly<OutsideClient>(KEEP_MS, 100, o.now)
  async function byDocument(id: string): Promise<OutsideClient | { wrong: string }> {
    const url = new URL(id)
    if (url.protocol !== "https:" || url.pathname === "/" || id.includes("#") || url.username || url.password || url.href !== id || /\/\.{1,2}(\/|$)/.test(id)) return { wrong: "The number of this program is no address of a description." }
    const before = kept.get(id)
    if (before) return before
    let text: string
    try {
      const answer = await o.reach(id, { method: "GET", headers: { accept: "application/json" }, mostBytes: MOST, timeoutMs: WAIT_MS })
      if (answer.status !== 200) return { wrong: `The description of this program is not at ${url.host}.` }
      text = answer.body
    } catch { return { wrong: `The description of this program could not be read from ${url.host}.` } }
    let said: unknown
    try { said = JSON.parse(text) } catch { return { wrong: "The description of this program cannot be read." } }
    // Otherwise one address could speak for another.
    if ((said as { client_id?: unknown } | null)?.client_id !== id) return { wrong: "The description at this address belongs to another program." }
    const client = read(said, () => id, url.host)
    if ("wrong" in client) return client
    // Known by the owner of the address, never by the name.
    const known: Record<string, Program["kind"]> = { "claude.ai": /claude-code/.test(url.pathname) ? "claude-code" : "claude", "claude.com": "claude", "chatgpt.com": /codex/.test(url.pathname) ? "codex" : "agent" }
    const found: OutsideClient = { ...client, kind: known[url.host] ?? "agent" }
    kept.put(id, found)
    return found
  }
  return {
    async of(id) {
      if (id.length > 4_000) return { wrong: "The number of this program is too long." }
      if (id.startsWith(MARK)) {
        try {
          const [name, ...backs] = JSON.parse(Buffer.from(id.slice(MARK.length), "base64url").toString("utf8")) as unknown[], client = read({ client_name: name, redirect_uris: backs }, registered, null)
          return "wrong" in client || client.id === id ? client : { wrong: "This program is not registered here. It has to register again." }
        } catch { return { wrong: "This program is not registered here. It has to register again." } }
      }
      return URL.canParse(id) ? byDocument(id) : { wrong: "This program is not registered here. It has to register again." }
    },
    register(said) {
      const client = read(said, registered, null)
      return "wrong" in client || client.id.length <= 4_000 ? client : { wrong: "The description of this program is too long." }
    },
  }
}
