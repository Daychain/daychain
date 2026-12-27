// Every request that the vault makes goes through here. The name is looked up, the
// address is checked, and the connection goes to exactly that address, so a name
// that leads elsewhere a moment later changes nothing. The certificate has to be
// for the name. Nothing is ever followed to another place.

import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import { isPublicAddress } from "../../engine/src/computer/egress.ts"
import type { Refused } from "../contract"
import { NoAnswer, VaultFault } from "./fault"
import { isHost, plainHost } from "./rules"

/** What reaches the network. Tests hand in their own. */
export type Outside = {
  resolve(host: string): Promise<string[]>
  /** Like fetch(), with an address in `url`. */
  fetch(url: string, init: BunFetchRequestInit): Promise<Response>
}
export const internet: Outside = {
  resolve: async host => (await lookup(host, { all: true })).map(entry => entry.address),
  fetch: (url, init) => fetch(url, init),
}

/** Where a request goes. `host` is the name that rules speak of. */
export type Target = { host: string; port: number; encrypted: boolean; path: string }
/** An address the owner of the machine has opened. */
type Opened = { host: string; port: number; encrypted: boolean }

const loopback = (address: string): boolean => address === "::1" || address.startsWith("127.")
const WAIT_MS = 5 * 60_000
/** Reached before anything was sent, so the next address may be tried. */
const NOT_REACHED = /^(ConnectionRefused|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|EADDRNOTAVAIL|HostUnreachable|NetworkUnreachable)$/

export function readInside(inside: readonly string[]): Opened[] {
  return inside.map(text => {
    const found = /^(http:\/\/)?(\[[0-9a-f:.]+\]|[^:/]+)(?::(\d{1,5}))?$/i.exec(text.trim()), host = plainHost(found?.[2] ?? ""), encrypted = !found?.[1]
    const port = Number(found?.[3] ?? (encrypted ? 443 : 80))
    if (!found || !isHost(host) || port < 1 || port > 65_535) throw new VaultFault(`"${text}" is not an address in your own network. Write a name such as grafana.house.example, or grafana.house.example:3000.`)
    return { host, port, encrypted }
  })
}

export type Connection = { target: Target; addresses: string[] }

export function createWays(options: { inside: readonly string[]; outside: Outside }) {
  const opened = readInside(options.inside), { outside } = options

  /** Reads where a request wants to go. Refuses what is not encrypted, unless it stays on this machine. */
  function targetOf(address: string, no: (why: Refused["why"], says: string) => never): Target {
    const url = new URL(address), host = plainHost(url.hostname), encrypted = url.protocol === "https:", port = Number(url.port || (encrypted ? 443 : 80))
    const target = { host, port, encrypted, path: url.pathname + url.search }
    const mine = opened.some(item => item.host === host && item.port === port && item.encrypted === encrypted)
    if (!encrypted && !mine) no("not_encrypted", `A secret only goes out encrypted, and http://${host} is not.`)
    if (encrypted && port !== 443 && !mine) no("wrong_host", `Only port 443 of ${host} may be used. For a service of your own, the owner of this machine can open ${host}:${port}.`)
    return target
  }

  /** What stands in `inside` for this name, for a program that cannot say whether it means http or https. */
  const inside = (host: string, port: number | null): Opened | null => opened.find(item => item.host === host && (port === null || item.port === port)) ?? null

  /** Looks the name up and leaves only addresses that may be used. */
  async function find(target: Target, no: (why: Refused["why"], says: string) => never): Promise<Connection> {
    const mine = opened.some(item => item.host === target.host && item.port === target.port), bare = target.host.replace(/^\[|\]$/g, "")
    const all = isIP(bare) ? [bare] : await outside.resolve(target.host).catch(() => { throw new NoAnswer(`${target.host} was not found. Check the name and the network.`) })
    const usable = all.filter(address => (mine ? target.encrypted || loopback(address) : isPublicAddress(address)))
    if (!usable.length) no(mine && !target.encrypted ? "not_encrypted" : "not_public", mine && !target.encrypted ? `A secret only goes out encrypted. ${target.host} is not on this machine.` : `${target.host} does not lead to a public address. For a service in your own network, the owner of this machine can open it.`)
    // Not every network has IPv6, and those that have it nearly always have the older one too.
    return { target, addresses: usable.sort((a, b) => Number(a.includes(":")) - Number(b.includes(":"))).slice(0, 4) }
  }

  /** Sends once. Another address is tried only when nothing was reached at the first. */
  async function send({ target, addresses }: Connection, init: { method: string; headers: Headers; body?: Uint8Array | string | null; signal?: AbortSignal | null; waitMs?: number }): Promise<Response> {
    const headers = new Headers(init.headers), named = !isIP(target.host.replace(/^\[|\]$/g, "")), usual = target.port === (target.encrypted ? 443 : 80)
    headers.set("host", usual ? target.host : `${target.host}:${target.port}`)
    const late = new AbortController(), timer = setTimeout(() => late.abort(), init.waitMs ?? WAIT_MS)
    const signal = init.signal ? AbortSignal.any([init.signal, late.signal]) : late.signal
    try {
      for (const [index, address] of addresses.entries()) {
        try {
          return await outside.fetch(`${target.encrypted ? "https" : "http"}://${address.includes(":") ? `[${address}]` : address}:${target.port}${target.path}`, {
            method: init.method, headers, redirect: "manual", signal, keepalive: false,
            ...(init.body === null || init.body === undefined ? {} : { body: init.body }),
            // A proxy in the settings of this machine only passes an encrypted connection on, unread. Without encryption it would read the
            // key, and such a request never leaves this machine anyway.
            ...(target.encrypted ? { tls: { rejectUnauthorized: true, ...(named ? { serverName: target.host } : {}) } } : { proxy: false }),
            // A stream of events may be quiet for hours.
            timeout: false,
          } as BunFetchRequestInit)
        } catch (error) {
          if (init.signal?.aborted) throw init.signal.reason
          const code = String((error as { code?: unknown }).code ?? "")
          if (NOT_REACHED.test(code) && index < addresses.length - 1) continue
          // The error of the system may repeat what was sent, so only its kind is used.
          throw new NoAnswer(/CERT|TLS|SSL|SIGNATURE|ALTNAME/i.test(code) ? `The certificate of ${target.host} is not in order (${code}), so nothing was sent.` : late.signal.aborted ? `${target.host} gave no answer in time.` : `${target.host} gave no answer.`)
        }
      }
      throw new NoAnswer(`${target.host} gave no answer.`)
    } finally { clearTimeout(timer) }
  }

  return { targetOf, inside, find, send }
}
export type Ways = ReturnType<typeof createWays>
