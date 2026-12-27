// What the tests of connectors share: made-up tools, a made-up vault's door, and
// servers that are only functions. No network and no container.

import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Card, ConnectorEntry, ConnectorsOptions, Grant, LiveTool, OutsideCall, ResolvedConnector, Role } from "../../contract"
import type { Asking, Door } from "../../../vault/contract"
import { readEntry } from "../../src/connect/entry"
import { liveTools, pinOf, placeOf } from "../../src/connect/pin"

/** The client package is only there after "bun install" in extend/. It is not installed on every machine. */
export const client: string | null = (() => { try { Bun.resolveSync("@modelcontextprotocol/client", import.meta.dir); return null } catch { return "@modelcontextprotocol/client is not installed here" } })()

const roots: string[] = []
export const folder = (): string => { const made = mkdtempSync(join(tmpdir(), "daychain-connect-")); roots.push(made); return made }
export const clean = (): void => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) }

export const raw = (name: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({ name, description: `Does ${name}.`, inputSchema: { type: "object", properties: { text: { type: "string" } } }, ...more })
export const live = (...tools: unknown[]): LiveTool[] => liveTools(tools)

/** An entry as the resolver of the factory would hand it over, approved with these tools. */
export function resolved(name: string, entry: ConnectorEntry, tools: LiveTool[] | null): ResolvedConnector {
  const { connector, faults } = readEntry(name, entry)
  if (!connector || faults.length) throw new Error(faults.map(({ at, what }) => `${at.join(".")} ${what}`).join("; "))
  return tools ? { ...connector, pin: pinOf(name, placeOf(connector), null, tools) } : connector
}

/** Hands each request to `answer` and keeps what it was asked for. */
export function door(answer: (request: Request) => Response | Promise<Response>): Door & { asked: Asking[]; sent: Request[] } {
  const asked: Asking[] = [], sent: Request[] = []
  return {
    asked, sent,
    async send(asking, request) { asked.push(asking); sent.push(request.clone()); return answer(request) },
    async serve(stream) { stream.destroy() },
    async hand(asking) { asked.push(asking); return "made-up-value" },
  }
}

export const grant = (attempt: number, role: Role = "coder", task: string | null = "T1"): Grant => ({ attempt, actor: `agent:${role}`, role, task, tools: [], write: [], deny: [], source: true, run: "none", sayTo: "none", memory: "none" })

export type Asked = { call: OutsideCall; card: Card }
/** Everything a factory gives to openConnectors(). `cards` are the questions that were put. */
export function around(approved: ResolvedConnector[], through: Door, more: Partial<ConnectorsOptions> = {}): ConnectorsOptions & { cards: Asked[]; kept: string[]; time: { now: number } } {
  const cards: Asked[] = [], kept: string[] = [], time = { now: Date.UTC(2026, 11, 26, 12) }
  return {
    factory: "F1", approved, door: through, folder: folder(), privateTerms: [], hide: text => text.replaceAll("made-up-value", "[hidden]"),
    about: () => ({ goal: "G1", person: "person:owner", strangers: false }),
    container: async () => { throw new Error("there are no containers here") },
    ask: async (call, card) => { cards.push({ call, card }); return `Q${cards.length}` },
    keep: async (_attempt, name, text) => { kept.push(text); return `read ${name}` },
    clock: { now: () => time.now, dayStart: () => Date.UTC(2026, 11, 26) }, cards, kept, time, ...more,
  }
}
/** The signal is there for an engine that passes one. */
export const context = (of: Grant): { grant: Grant; computer: null; signal: AbortSignal } => ({ grant: of, computer: null, signal: new AbortController().signal })
