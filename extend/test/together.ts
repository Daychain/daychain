// What the tests of the whole share: a factory on disk, a real vault with a real door,
// a made-up internet with a package registry that wants a key, and a model program
// that speaks with the engine's own tool server.

import { createToolServer, type ToolServer } from "../../engine/src/tools/server"
import { stage, type Got, type Service } from "../../vault/test/stage"
import type { ToolDef } from "../../engine/src/contract"
import type { Card, ConnectorEntry, Extended, ExtendedOptions, OutsideCall, Workshop } from "../contract"
import { openExtend } from "../src"
import { grant } from "./connect/help"
import { workshop } from "./grow/help"
import { factory } from "./plugins/help"

export const owner = "person:owner" as const, KEY = "made-up-key-4711"
/** A package registry of one's own, at which nobody gets anything without the key. */
export function house(got: Got): Response {
  if (got.headers["authorization"] !== `Bearer ${KEY}`) return Response.json({ error: "who are you?" }, { status: 401 })
  if (got.path === "/npm/plants/latest") return Response.json({ name: "plants", version: "1.2.0", description: `Names of plants. Your header was ${got.headers["authorization"]}.`, license: "MIT" })
  if (got.path === "/npm/plants") return Response.json({ "dist-tags": { latest: "1.2.0" }, versions: { "1.1.0": {}, "1.2.0": {} } })
  return Response.json({}, { status: 404 })
}
export const HOUSE = (more: Partial<NonNullable<ConnectorEntry["x-daychain"]>> = {}): ConnectorEntry => ({ url: "https://packages.house.example/npm", "x-daychain": { from: "npm", key: { secret: "HOUSE_NPM", put: { header: "authorization", before: "Bearer " } }, tools: { get_package: "read", list_versions: "read" }, roles: ["coder"], ...more } })

const open: (() => Promise<void> | void)[] = []
export async function end(): Promise<void> { for (const close of open.splice(0).reverse()) await close() }

export type Together = Awaited<ReturnType<typeof together>>
export async function together({ shop = workshop().shop, files = {}, more = {}, services = {} }: { shop?: Workshop; files?: Record<string, string>; more?: Partial<ExtendedOptions>; /** More hosts of the made-up internet. */ services?: Record<string, Service> } = {}) {
  const made = await factory(files), at = await stage({ "packages.house.example": house, ...services }), cards: { call: OutsideCall; card: Card }[] = []
  open.push(() => at.end())
  const whole: Extended = await openExtend({
    where: made.where, vault: at.vault, workshop: shop, strangers: () => false, about: () => ({ goal: "G1", person: owner, strangers: false }),
    container: async () => { throw new Error("there are no containers here") }, ask: async (call, card) => { cards.push({ call, card }); return `Q${cards.length}` }, keep: async (_attempt, name) => `read ${name}`, ...more,
  })
  open.push(() => whole.close())
  const key = (hosts = ["packages.house.example"]) => at.vault.add({ name: "HOUSE_NPM", kind: "key", owner: { kind: "factory", factory: whole.factory }, purpose: "Packages of the house.", place: { in: "file" }, hosts, factories: null, endsAt: null }, KEY, owner)
  return { ...made, ...at, whole, cards, key }
}

export type Session = { names: string[]; call(name: string, args: object): Promise<{ text: string; isError: boolean }> }
/** One session: what the engine opens for it, and what a model program can do with it. */
export async function session(whole: Pick<Extended, "tools">, attempt: number, role: Parameters<typeof grant>[1] = "coder", task: string | null = "T1"): Promise<Session> {
  const of = grant(attempt, role, task), deferred: ToolDef[] = await whole.tools(of)
  const server: ToolServer = createToolServer({ core: [], deferred, record: () => {}, over: () => false, clock: { now: Date.now, after: (ms: number, work: () => void) => { const timer = setTimeout(work, ms); return () => clearTimeout(timer) } } })
  open.push(() => server.stop())
  const { url, token } = server.open({ ...of, tools: ["tool_search", "tool_call", ...deferred.map(({ name }) => name)] }, null)
  let id = 0
  return { names: deferred.map(({ name }) => name), async call(name, args) {
    const response = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }) })
    const { result, error } = await response.json() as { result?: { content: { text: string }[]; isError: boolean }; error?: { message: string } }
    return result ? { text: result.content[0]!.text, isError: result.isError } : { text: error?.message ?? "nothing", isError: true }
  } }
}
