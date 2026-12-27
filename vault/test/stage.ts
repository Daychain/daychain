// A stage for the tests: a folder of its own, a clock, and a small internet of
// made-up services that write down everything they get. No request leaves this
// machine, and every value is made up.

import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Asking, NewSecret, Use, Vault, VaultOptions } from "../contract"
import { openVault, privateFile, type Around } from "../src/index"
import type { Outside } from "../src/outside"

export type Got = { host: string; address: string; method: string; path: string; headers: Record<string, string>; body: string }
export type Service = (got: Got, request: Request) => Response | Promise<Response>

/** Services by name. Each gets a public-looking address; the connection really goes to one server on this machine. */
export function madeUpInternet(services: Record<string, Service>, addresses: Record<string, string[]> = {}) {
  const got: Got[] = [], names = Object.keys(services)
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0, idleTimeout: 0,
    async fetch(request) {
      const headers = Object.fromEntries(request.headers), host = headers["x-stage-host"]!, address = headers["x-stage-address"]!, url = new URL(request.url)
      delete headers["x-stage-host"], delete headers["x-stage-address"]
      const one: Got = { host, address, method: request.method, path: url.pathname + url.search, headers, body: await request.text() }
      got.push(one)
      return (services[host.replace(/:\d+$/, "")] ?? (() => new Response("nobody lives here", { status: 418 })))(one, request)
    },
  })
  const outside: Outside = {
    resolve: async host => { const found = addresses[host] ?? (names.includes(host) ? [`93.184.216.${names.indexOf(host) + 1}`] : null); if (!found) throw new Error("not found"); return found },
    // What the real one gets is an address and the name for the certificate. Here both are only written down.
    fetch: (address, init) => {
      const url = new URL(address), headers = new Headers(init.headers as Headers), tls = init.tls as { serverName?: string; rejectUnauthorized?: boolean } | undefined, name = headers.get("host")!
      if (url.protocol === "https:" && (!tls?.rejectUnauthorized || (tls.serverName ?? url.hostname) !== name.replace(/:\d+$/, ""))) throw new Error("the certificate would not be checked for the right name")
      headers.set("x-stage-host", name)
      headers.set("x-stage-address", url.host)
      headers.delete("host")
      return fetch(`http://127.0.0.1:${server.port}${url.pathname}${url.search}`, { ...init, tls: undefined, headers } as BunFetchRequestInit)
    },
  }
  return { got, outside, stop: () => server.stop(true) }
}

export const VALUE = "made-up/Value+4711&more"
export const person = "person:robin" as const

export async function stage(services: Record<string, Service> = {}, options: Partial<VaultOptions> = {}, around: Partial<Around> = {}, addresses: Record<string, string[]> = {}) {
  const folder = mkdtempSync(join(tmpdir(), "daychain-vault-")), net = madeUpInternet(services, addresses), clock = { at: Date.parse("2027-01-04T09:00:00Z") }
  const vaults: Vault[] = []
  const again = async (more: Partial<VaultOptions> = {}, others: Partial<Around> = {}): Promise<Vault> => {
    const vault = await (openVault as (options: VaultOptions, around: Partial<Around>) => Promise<Vault>)({ folder: join(folder, "vault"), key: privateFile(join(folder, "vault")), given: null, inside: [], machineOwner: by => by === person, now: () => clock.at, ...options, ...more }, { outside: net.outside, items: null, ...around, ...others })
    vaults.push(vault)
    return vault
  }
  return { folder, at: join(folder, "vault"), net, got: net.got, clock, again, vault: await again(), end() { for (const vault of vaults) vault.close(); net.stop(); rmSync(folder, { recursive: true, force: true }) } }
}
export type Stage = Awaited<ReturnType<typeof stage>>

export const secret = (more: Partial<NewSecret> = {}): NewSecret => ({ name: "LINEAR", kind: "key", owner: { kind: "factory", factory: "shop" }, purpose: "Issues of the shop.", place: { in: "file" }, hosts: ["mcp.linear.example"], factories: null, endsAt: null, ...more })
export const use = (more: Partial<Use> = {}): Use => ({ secret: "LINEAR", by: { kind: "connector", name: "linear" }, how: "door", hosts: ["mcp.linear.example"], put: { header: "authorization", before: "Bearer " }, roles: ["coder"], as: "factory", ...more })
export const asking = (more: Partial<Asking> = {}): Asking => ({ factory: "shop", project: "acme/shop", secret: "LINEAR", by: { kind: "connector", name: "linear" }, role: "coder", task: "T1", attempt: 7, person: person, ...more })
export const refusal = async (work: Promise<unknown>): Promise<string> => work.then(() => "sent", (error: { why?: string; name: string; message: string }) => error.why ?? `${error.name}: ${error.message}`)
