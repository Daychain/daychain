// How a request leaves when no key is involved. With a key it is the vault's door
// that sends, and that checks the same: an exact host, HTTPS, a public address.

import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import { isPublicAddress } from "../../../engine/src/computer/egress"
import { Trouble } from "./trouble"

export type Send = (request: Request) => Promise<Response>
/**
 * `inside`: addresses in an own network that the owner of the machine has opened, written as in VaultOptions: "grafana.house.example",
 * "grafana.house.example:3000", and without encryption only on this very machine, "http://127.0.0.1:3000".
 * `find` gives the addresses of a name, and `fetch` reaches one of them. Tests hand in their own.
 */
export type Ways = { inside?: readonly string[]; find?: (host: string) => Promise<string[]>; fetch?: (url: URL, init: BunFetchRequestInit) => Promise<Response> }

const find = async (host: string): Promise<string[]> => (await lookup(host, { all: true })).map(item => item.address)
const bare = (host: string): string => host.replace(/^\[|\]$/g, "")
const originOf = (text: string): string | null => { try { return new URL(text.includes("://") ? text : `https://${text}`).origin } catch { return null } }

/** Sends to these hosts and to no other. A redirect comes back as it is. */
export function plainSend(hosts: Iterable<string>, ways: Ways = {}): Send {
  const allowed = new Set(hosts), inside = new Set((ways.inside ?? []).map(originOf))
  return async request => {
    const url = new URL(request.url), host = url.hostname, own = inside.has(url.origin), secure = url.protocol === "https:", no = (says: string): never => { throw new Trouble("refused", `Nothing was sent: ${says}`, "no") }
    if (!allowed.has(host)) no(`${host} is not an address of this service.`)
    if (url.username || url.password) no("an address may not hold a name or a password.")
    if (!own && (!secure || url.port !== "")) no(`${host} can only be reached over HTTPS on the usual port.`)
    const found = isIP(bare(host)) ? [bare(host)] : await (ways.find ?? find)(host).catch(() => no(`nobody knows the address of ${host}. Is this machine online?`))
    // Many machines have no way out over IPv6, so the other form goes first.
    const address = found.filter(item => (own ? secure || item === "::1" || item.startsWith("127.") : isPublicAddress(item))).sort((a, b) => isIP(a) - isIP(b))[0]
    if (!address) return no(own ? `${host} is not on this machine, so it is only reached over HTTPS.` : `${host} does not lead to a public address.`)
    // To the address that was checked. The name could lead somewhere else a moment later.
    const to = new URL(url)
    to.hostname = isIP(address) === 6 ? `[${address}]` : address
    const headers = new Headers(request.headers)
    headers.set("host", url.host)
    const body = request.body === null ? null : await request.arrayBuffer()
    return (ways.fetch ?? fetch)(to, { method: request.method, headers, body, redirect: "manual", signal: request.signal, ...(secure && !isIP(bare(host)) ? { tls: { serverName: host } } : {}) })
  }
}

/** The same answer, which ends with an error after `most` bytes. A service could otherwise send without end. `end` is called when all of it has come. */
export function atMost(response: Response, most: number, over: () => Error, end?: () => void): Response {
  if (response.body === null) return response
  let size = 0
  const counted = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(part, out) { if ((size += part.length) > most) out.error(over()); else out.enqueue(part) },
    flush() { end?.() },
  }))
  return new Response(counted, { status: response.status, statusText: response.statusText, headers: response.headers })
}
