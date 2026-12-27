// Opens the connection to the service of a connector, whichever kind it is.

import { serveOutgoing } from "../../../engine/src/computer/egress"
import { oneLine } from "../../../engine/src/text"
import { entryOf } from "../catalogue"
import type { ConnectorContainer, ConnectorContainers, ResolvedConnector } from "../../contract"
import type { Asking, Door } from "../../../vault/contract"
import { openAddress, openLine, type Caller } from "./client"
import { openOwn, own } from "./own"
import { plainSend } from "./send"
import { Trouble } from "./trouble"

export type Opening = { door: Door; container: ConnectorContainers; inside?: string[] }
/** On its way an answer may be this large. What an agent reads of it is much less. */
export const MOST_BYTES = 16 * 1024 * 1024
const NODES = { memoryMb: 512, cpus: 1, pids: 128, minutes: 60 }

export const hostOf = (connector: Pick<ResolvedConnector, "url" | "hosts">): string => (connector.url ? new URL(connector.url).hostname : connector.hosts[0] ?? "")

/** `who` goes to the vault with each request. It decides whether the key may be used, and writes it down. */
export async function open(connector: Pick<ResolvedConnector, "name" | "from" | "url" | "headers" | "image" | "key" | "hosts" | "limits">, who: Omit<Asking, "secret">, by: Opening, signal?: AbortSignal): Promise<Caller> {
  const { url, headers, image, key, hosts } = connector, bounds = { seconds: connector.limits.seconds, bytes: MOST_BYTES }
  const asking: Asking | null = key ? { ...who, secret: key.secret } : null
  if (image) return openImage(connector, image, asking, by, signal)
  if (url === null) throw new Trouble("refused", `${connector.name} has no address.`, "no")
  const allowed = new Set(hosts), plain = plainSend(hosts, by.inside ? { inside: by.inside } : {})
  const send = asking === null ? plain : async (request: Request): Promise<Response> => {
    const { hostname } = new URL(request.url)
    if (!allowed.has(hostname)) throw new Trouble("refused", `Nothing was sent: ${hostname} is not an address of this service.`, "no")
    return by.door.send(asking, request)
  }
  // Functions of ours also serve the same kind of service at another address, such as a package registry of your own. Nothing is known about
  // that one, so its answers count as words of strangers, whatever `from` says.
  const entry = entryOf(connector), name = entry === null ? connector.from : entry.kind === "own" ? entry.name : null, tools = name !== null && Object.hasOwn(own, name) ? own[name] : undefined
  return tools ? openOwn(tools, { url, headers, send }, bounds) : openAddress({ url, headers, send }, bounds, signal)
}

async function openImage(connector: Pick<ResolvedConnector, "name" | "key" | "hosts" | "limits">, image: NonNullable<ResolvedConnector["image"]>, asking: Asking | null, by: Opening, signal?: AbortSignal): Promise<Caller> {
  const { name, key, limits } = connector, hosts = new Set(connector.hosts), handed = key?.how === "handed" && asking !== null
  const secrets: Record<string, string> = handed ? { [key.secret]: await by.door.hand(asking) } : {}
  // Told to call its service without encryption, so that the door can read the request and add the key. The door encrypts.
  const env: Record<string, string> = image.base ? { [image.base.env]: image.base.url.replace(/^https:/, "http:") } : {}
  let container: ConnectorContainer
  try {
    container = await by.container({ image: image.name, workdir: "/", setup: [], services: [], checks: {}, env, secrets: Object.keys(secrets), allowHosts: [...hosts], limits: NODES }, name, {
      serve: client => (asking !== null && !handed ? by.door.serve(client, asking, hosts) : serveOutgoing(client, hosts)), secrets,
    })
  } catch (error) { throw new Trouble("no_answer", `The program of ${name} could not be started.`, "no", null, { last: oneLine(error instanceof Error ? error.message : String(error), 300) }) }
  try {
    const caller = await openLine(() => container.line(image.command), name, { seconds: limits.seconds, bytes: MOST_BYTES }, signal)
    return { ...caller, async close() { await caller.close(); await container.end() } }
  } catch (error) {
    const last = oneLine(container.said(), 200)
    await container.end().catch(() => {})
    // Its last words go to the owner only when they can hold no key.
    if (error instanceof Trouble && last && !handed) throw new Trouble(error.why, error.message, error.reached, error.challenge, { ...error.others, last })
    throw error
  }
}
