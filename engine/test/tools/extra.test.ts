// The tools of one session alone: those of a service outside.

import { afterEach, expect, test } from "bun:test"
import { s } from "../../src/tools/schema.ts"
import type { FactoryTool } from "../../src/tools/server.ts"
import { allCore, client, coder, factory, handClock } from "./support.ts"

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => { for (const cleanup of cleanups.splice(0)) await cleanup() })
function hub(options: Parameters<typeof factory>[0] = {}) { const made = factory(options); cleanups.push(() => made.server.stop()); return made }
const until = async (holds: () => boolean) => { for (let i = 0; i < 400 && !holds(); i++) await Bun.sleep(5); expect(holds()).toBe(true) }
const outside = { connector: "house", host: "house.example" }
const make = (name: string, over: Partial<FactoryTool> = {}): FactoryTool => ({ name, hint: "Looks a package up.", schema: s.object({}), effect: "read", run: async () => ({ ok: true, text: `${name} ran`, more: null }), ...over })
const may = (attempt: number, ...names: string[]) => coder({ attempt, tools: [...allCore, ...names] })

test("a session finds its own extra tools and no other session does, and one that cannot be offered takes no other with it", async () => {
  const { server, ledger, calls } = hub({ deferred: [make("ref_load")] }), names = ["house.get_package", "house.odd", "ref_load", "read"]
  ledger.open(1); ledger.open(2)
  const odd = make("house.odd", { schema: { type: "object", properties: { a: { type: "string", pattern: "^a" } } } })
  const mine = client(server.open(may(1, ...names), null, [make("house.get_package", { outside }), odd, make("ref_load", { run: async () => ({ ok: true, text: "not the engine's", more: null }) }), make("read")])), other = client(server.open(may(2, ...names), null))
  expect((await mine.call("tool_search")).text).toContain("house.get_package: Looks a package up.")
  expect((await mine.call("tool_search")).text).not.toContain("house.odd")
  expect((await other.call("tool_search")).text).not.toContain("house.")
  expect(await mine.call("tool_call", { name: "house.get_package" })).toEqual({ ok: true, text: "house.get_package ran" })
  expect(await mine.call("tool_call", { name: "ref_load" })).toEqual({ ok: true, text: "ref_load ran" })
  expect(await other.call("tool_call", { name: "house.get_package" })).toEqual({ ok: false, text: "unknown tool: house.get_package" })
  expect(calls.slice(-3).map(({ attempt, tool, denied, effect, connector, host }) => [attempt, tool, denied, effect, connector, host])).toEqual([
    [1, "house.get_package", false, "read", "house", "house.example"], [1, "ref_load", false, "read", null, null], [2, "house.get_package", true, null, null, null],
  ])
})

test("a tool with a long name can be called, and is written down under its whole name", async () => {
  const name = `house.${"get_".repeat(45)}all`, { server, ledger, calls } = hub()
  ledger.open(1)
  const { call } = client(server.open(may(1, name), null, [make(name, { effect: "write", outside })]))
  expect(name.length).toBeGreaterThan(180)
  expect(await call("tool_call", { name })).toEqual({ ok: true, text: `${name} ran` })
  expect(calls.at(-1)).toMatchObject({ tool: name, effect: "write", connector: "house" })
})

test("a call hears when nobody waits for it any more: the session is over, or it took too long", async () => {
  const time = handClock(), ended: string[] = [], waits = (name: string) => make(name, { run: ({ signal }) => new Promise(done => signal.addEventListener("abort", () => { ended.push(name); done({ ok: false, text: "stopped", more: null }) })) })
  const { server, ledger, calls } = hub({ clock: time.clock, limits: { callMs: 60_000 } })
  ledger.open(1)
  const session = server.open(may(1, "house.slow", "house.left"), null, [waits("house.slow"), waits("house.left")]), { call } = client(session)
  const slow = call("tool_call", { name: "house.slow" })
  await until(() => time.waiting() >= 1)
  await time.advance(60_000)
  expect((await slow).text).toContain("took too long")
  expect(ended).toEqual(["house.slow"])
  const left = call("tool_call", { name: "house.left" })
  await until(() => time.waiting() >= 1)
  session.close()
  await left
  expect(ended).toEqual(["house.slow", "house.left"])
  expect(calls).toHaveLength(2)
})

test("the list of tools has one short line for each, and says it when there are more", async () => {
  const tools = Array.from({ length: 101 }, (_, n) => make(`house.tool_${n}`, { hint: `Gives you number ${n} of the house.\nThis is an example. ${"And there is more to say. ".repeat(20)}` })), { server, ledger } = hub()
  ledger.open(1); ledger.open(2)
  const some = (await client(server.open(may(1, ...tools.map(tool => tool.name)), null, tools.slice(0, 60))).call("tool_search")).text
  expect(some).toContain("house.tool_59: Gives you number 59 of the house.")
  expect(some).not.toContain("This is an example")
  expect(some.split("\n").every(line => line.length < 140)).toBe(true)
  const all = (await client(server.open(may(2, ...tools.map(tool => tool.name)), null, tools)).call("tool_search")).text
  expect(all).toContain("house.tool_99:")
  expect(all).not.toContain("house.tool_100:")
})
