// The record: who did what, for whom, through which way in, with whose yes. And what left the factory.

import { afterAll, beforeAll, expect, test } from "bun:test"
import type { Caller } from "../../api/contract"
import { recordCall, records } from "../src/audit"
import { factory, type Factory, T0 } from "./door.harness"

const HOUR = 3_600_000
let f: Factory
beforeAll(async () => { f = await factory() })
afterAll(() => f.stop())

const olive = (surface: Caller["surface"]): Caller => ({ kind: "person", person: { id: "olive", name: "Olive", role: "owner" }, signIn: f.olive.device, surface })
const agent: Caller = { kind: "program", person: { id: "mel", name: "Mel", role: "member" }, program: { id: "claude-code-mel", name: "Claude Code", grant: {} as never }, signIn: "x", surface: "agent", says: "a helper" }

test("what a program does is on record with its person, the request that a person confirmed, and whether it was done", () => {
  const entry = { at: T0, from: "10.0.0.7", target: "G12", detail: "Search", ok: true, ask: null }
  recordCall(f.store, { ...entry, caller: agent, operation: "goals.create", request: "rq_1" })
  recordCall(f.store, { ...entry, caller: agent, operation: "goals.cancel", ok: false })
  recordCall(f.store, { ...entry, caller: olive("command"), operation: "limits.set", target: "shop", ask: "ask_7" })
  recordCall(f.store, { ...entry, caller: { kind: "nobody", here: false, surface: "webhook" }, operation: "goals.create", target: "G13", ok: false })
  expect(records(f.store, { limit: 10 })).toEqual({
    items: [
      { id: 4, at: T0, by: { kind: "person", id: "unknown", name: "unknown", for: null, through: "webhook" }, from: "10.0.0.7", operation: "goals.create", target: "G13", detail: "Search", ask: null, ok: false },
      { id: 3, at: T0, by: { kind: "person", id: "olive", name: "Olive", for: null, through: "command" }, from: "10.0.0.7", operation: "limits.set", target: "shop", detail: "Search", ask: "ask_7", ok: true },
      { id: 2, at: T0, by: { kind: "program", id: "claude-code-mel", name: "Claude Code", for: "Mel", through: "agent" }, from: "10.0.0.7", operation: "goals.cancel", target: "G12", detail: "Search", ask: null, ok: false },
      { id: 1, at: T0, by: { kind: "program", id: "claude-code-mel", name: "Claude Code", for: "Mel", through: "agent" }, from: "10.0.0.7", operation: "goals.create", target: "G12", detail: "Search", ask: null, ok: true },
    ], next: null, mark: null,
  })
  // The list of the first protocol has the same lines, and says how it came as well.
  expect(f.store.auditLog({ limit: 4 }).map(({ via, program, for: whose, request, token }) => [via, program, whose, request, token?.id])).toEqual([
    ["webhook", undefined, undefined, undefined, undefined], ["command", undefined, undefined, undefined, f.olive.device], ["agent", "claude-code-mel", "Mel", undefined, undefined], ["agent", "claude-code-mel", "Mel", "rq_1", undefined],
  ])
})

test("the record can be asked by person, program, operation, thing and time", () => {
  const ids = (input: Parameters<typeof records>[1]) => records(f.store, input).items.map(({ id }) => id)
  recordCall(f.store, { at: T0 + HOUR, caller: olive("app"), operation: "goals.change", target: "50%_off", detail: "", ok: true, ask: null, from: "" })
  expect(ids({ by: "mel" })).toEqual([2, 1])
  expect(ids({ by: "claude-code-mel" })).toEqual([2, 1])
  expect(ids({ operation: "goals." })).toEqual([5, 4, 2, 1])
  expect(ids({ operation: "goals.create" })).toEqual([4, 1])
  expect(ids({ operation: "goals" })).toEqual([])
  expect(ids({ operation: "%." })).toEqual([])
  expect(ids({ target: "50%_off" })).toEqual([5])
  expect(ids({ from: T0 + 1 })).toEqual([5])
  expect(ids({ to: T0 + 1, by: "olive" })).toEqual([3])
  // New lines do not move a part that somebody is reading.
  const first = records(f.store, { limit: 2 })
  recordCall(f.store, { at: T0 + HOUR, caller: olive("app"), operation: "goals.change", target: "x", detail: "", ok: true, ask: null, from: "" })
  expect(records(f.store, { limit: 2, after: first.next! }).items.map(({ id }) => id)).toEqual([3, 2])
  expect(() => records(f.store, { after: "r_x' OR 1=1" })).toThrow("not a part of this list")
})

test("a change over the door and its line in the record belong together, with the way it came", async () => {
  await f.door("POST", "/api/workstreams/shop/pause", { as: "mel", headers: { "x-daychain-surface": "cli" } })
  // What a caller says about itself is not believed.
  expect(records(f.store, { operation: "work.pause" }).items[0]).toMatchObject({ by: { kind: "person", id: "mel", name: "Mel", through: "app" }, target: "shop", ok: true })
  const terminal = f.person("Tom", "member", { surface: "command", way: "here" })
  await f.door("POST", "/api/workstreams/shop/pause", { as: terminal.token })
  expect(records(f.store, { by: "tom" }).items[0]!.by.through).toBe("command")
})

test("what left is counted by address and reason, with what was refused, and never with what was sent", async () => {
  const { outside } = f, one = { project: "shop", host: "Registry.Example.com ", why: "Packages for the checks", allowedBy: "the project's list" }
  outside.add({ ...one, bytes: 1000 }); outside.add({ ...one, bytes: 500, calls: 3 }); outside.add({ ...one, at: T0 - 5 * HOUR, bytes: 7 })
  outside.add({ project: null, host: "evil.example", why: "A step asked for it", allowedBy: "nobody", refused: 2 })
  outside.add({ project: "books", host: "models.example", why: "Model calls", allowedBy: "Olive", bytes: NaN, calls: -4 })
  const list = async (input: Record<string, unknown>) => (await f.call("records.outside", input, "olive")).items
  expect(await list({})).toEqual([
    { host: "registry.example.com", why: "Packages for the checks", allowedBy: "the project's list", calls: 5, bytes: 1507, refused: 0 },
    { host: "evil.example", why: "A step asked for it", allowedBy: "nobody", calls: 0, bytes: 0, refused: 2 },
    { host: "models.example", why: "Model calls", allowedBy: "Olive", calls: 1, bytes: 0, refused: 0 },
  ])
  expect((await list({ from: T0 }))[0]).toMatchObject({ calls: 4, bytes: 1500 })
  expect((await list({ to: T0 }))).toHaveLength(1)
  await expect(f.call("records.outside", {}, "mel")).rejects.toMatchObject({ code: "role" })
})

test("the name of the factory is changed by an operation, and everybody sees it", async () => {
  expect(await f.call("factory.rename", { name: "  Plant shop  " }, "olive")).toEqual({ name: "Plant shop" })
  expect((await f.door("GET", "/api/me", { as: "vic" })).body.factory.name).toBe("Plant shop")
  const nonce = crypto.getRandomValues(Buffer.alloc(32)).toString("base64url")
  expect(await f.call("factory.identity", { nonce }, "olive")).toMatchObject({ key: f.identity.key, moved: false })
})
