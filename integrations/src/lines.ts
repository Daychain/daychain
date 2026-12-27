// The road to one factory: on this computer, over ssh, or at an address. Whoever has a line can call; the sign-in is no part of it.

import { Database } from "bun:sqlite"
import { existsSync, lstatSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { Line, OpenLine } from "../../api/contract"
import { NoAnswer } from "../../api/src/client"
import { DEFAULT_BIND, DEFAULT_PORT } from "../../server/src/config"
import { askProof } from "../../server/src/proof"
import type { Place } from "../../shell/connect/contract/client-contract"
import { clientHome, code, type Env } from "./files"
import { doorOf, serverPlace } from "./on-server"
import { serverOf } from "./places"
import { sshLine } from "./ssh"
import { Trouble } from "./trouble"

/** The file with the keys of servers that this person said yes to. */
export const knownServers = (env: Env): string => join(clientHome(env), "servers")

export const openLine: OpenLine = (place, o) => openLineIn(process.env, place, o)
/** The same with another environment, for the commands and for tests. */
export async function openLineIn(env: Env, place: Place, o: { timeoutMs: number; ssh?: string }): Promise<Line> {
  const server = serverPlace(place)
  if (server) return line(`The factory ${server.short} of this server`, "http://localhost", { unix: await doorOf(server) })
  if (place.kind === "here") return here(place.home)
  if (place.kind === "https") return away(place)
  return sshLine(place, place.factory, { env, known: knownServers(env), timeoutMs: o.timeoutMs, ...(o.ssh ? { program: o.ssh } : {}) })
}

const SILENT = ["ConnectionRefused", "ECONNREFUSED", "ENOENT", "FailedToOpenSocket", "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH", "DNSException"]
const line = (where: string, base: string, more: { unix?: string } = {}): Line => ({
  where,
  async fetch(path, init) {
    try { return await fetch(base + path, { ...init, ...more, redirect: "error" } as RequestInit) } catch (error) {
      if (init.signal?.aborted) throw error
      throw new NoAnswer(where, SILENT.includes(code(error)) || SILENT.includes((error as Error).name) ? "no" : "maybe")
    }
  },
  close() {},
})

/** Something else can listen on the port. The sign-in only goes to what shows that it can read this folder. */
async function here(home: string): Promise<Line> {
  const where = "The factory on this computer", off = new NoAnswer(where, "no", null, "Start it with daychain up.")
  if (!existsSync(home)) throw off
  const folder = lstatSync(home)
  if (!folder.isDirectory() || (process.getuid && folder.uid !== process.getuid()) || (folder.mode & 0o022) !== 0) throw new Trouble(`Others can write in ${home}, so what answers there is not trusted.`, `Make it yours alone: chmod 700 ${JSON.stringify(home)}`, 5)
  const door = join(home, "door.sock")
  if (existsSync(door) && lstatSync(door).isSocket()) {
    const found = line(where, "http://localhost", { unix: door })
    try { await found.fetch("/api/health", { signal: AbortSignal.timeout(3_000) }); return found } catch {}
  }
  const url = addressHere(home), proven = await askProof(url, home)
  if (proven.state === "down") throw off
  if (proven.state === "other") throw new Trouble(`Something answers at ${url}, but it is not the factory of ${home}. Nothing was sent to it.`, "See what runs there, or start the factory on another port.", 5)
  return line(where, url)
}

/** Where the service says it is. Without a word from it: where it would be by its settings. */
export function addressHere(home: string): string {
  try {
    const store = new Database(join(home, "control.db"), { readonly: true })
    try {
      const row = store.query("SELECT value FROM kv WHERE key = 'service:url'").get() as { value: string } | null
      if (row && /^http:\/\/(127(\.\d+){3}|localhost|\[::1\]):\d+$/.test(row.value)) return row.value
    } finally { store.close() }
  } catch {}
  let port = DEFAULT_PORT
  try { const set = JSON.parse(readFileSync(join(home, "config.json"), "utf8")) as { port?: unknown }; if (Number.isInteger(set.port)) port = set.port as number } catch {}
  return `http://${DEFAULT_BIND}:${port}`
}

function away(place: Extract<Place, { kind: "https" }>): Line {
  const base = `https://${serverOf(place)}`
  return line(base.replace(/:443$/, ""), base)
}
