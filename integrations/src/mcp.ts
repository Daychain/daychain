// `daychain mcp`: the agents' door over standard input and output, for every client on this computer. The settings of the client name only this
// command. The sign-in is in a file that only this person can read, so nothing secret stands in anybody's settings.

import { existsSync } from "node:fs"
import { isAbsolute } from "node:path"
import type { Client, Door, KnownFactory, Rpc } from "../../api/contract"
import { createDoor, serveStdio } from "../../api/src/mcp/index"
import { projectHere } from "../cli/calls"
import { NoSignIn, openConnections, type Desk } from "./connections"
import type { Env } from "./files"
import { lazyClient } from "./lazy"
import { letIn, programName } from "./programs"

type Thing = Record<string, unknown>
const thing = (value: unknown): Thing => (typeof value === "object" && value !== null ? value as Thing : {})
/** What the client calls itself: in the handshake of the older protocols, in every message of the newest. */
const saysOf = (message: Rpc): string | null => {
  const params = thing(message.params), info = thing(message.method === "initialize" ? params["clientInfo"] : thing(params["_meta"])["io.modelcontextprotocol/clientInfo"])
  return typeof info["name"] === "string" ? `${info["name"]} ${typeof info["version"] === "string" ? info["version"] : ""}`.trim() : null
}

export type McpOptions = { env: Env; folder: string; as: string | null; at: string | null; version: string }
export function makeMcp(o: McpOptions, desk: Desk = openConnections({ env: o.env, surface: "agent" })): Door {
  let says = "", as = o.as
  const clients = new Map<string, Client>(), projects = new Map<string, Promise<string | null>>()
  // Claude Code names the folder of the session. Others start this command in it.
  const named = o.env["CLAUDE_PROJECT_DIR"], folder = named && isAbsolute(named) && existsSync(named) ? named : o.folder
  const clientOf = (factory: KnownFactory): Client => {
    const key = `${factory.id} ${as}`, had = clients.get(key)
    if (had) return had
    // Never with the person's own sign-in: what an agent does has to be on the record under its own name.
    const made = lazyClient(factory.name, async () => { if (as === null) throw new NoSignIn("This client did not say what it is.", "Start it as: daychain mcp --as <name>"); return desk.client(factory, as) })
    clients.set(key, made)
    return made
  }
  const first = (): Promise<KnownFactory> => desk.need(o.at, folder)
  const door = createDoor({
    version: o.version,
    async factories() {
      const main = await first(), others = o.at ? [] : (await desk.all()).filter(it => it.id !== main.id && !it.off && as !== null && desk.signInOf(it, as))
      return [main, ...others].map(factory => ({ name: factory.name, client: clientOf(factory), isDefault: factory.id === main.id }))
    },
    projectHere(name) {
      let found = projects.get(name)
      if (!found) {
        found = (async () => { const factory = await desk.need(name, folder), it = await projectHere(clientOf(factory), folder); return "id" in it ? it.id : null })()
        projects.set(name, found)
        // A factory that was off is asked again the next time.
        void found.catch(() => projects.delete(name))
      }
      return found
    },
    async signedOut() { return as ? letIn(desk, await first(), as, says || as) : "This client did not say what it is. Start it as: daychain mcp --as <name>" },
  })
  return {
    handle(message, send, options) {
      const said = saysOf(message)
      if (said) { says = said; as ??= programName(said) || null }
      return door.handle(message, send, options)
    },
    close() { door.close(); for (const client of clients.values()) client.close() },
  }
}

export async function mcp(o: McpOptions, io: { input: ReadableStream<Uint8Array>; write(line: string): void; signal: AbortSignal }): Promise<void> {
  const door = makeMcp(o)
  try { await serveStdio(door, io) } finally { door.close() }
}
