// The vault and the connectors in one process, an engine in another: what goes over the
// line, and what never does.

import { afterEach, expect, test } from "bun:test"
import { statSync } from "node:fs"
import { connect, createServer } from "node:net"
import { join } from "node:path"
import { openVault, privateFile } from "../../vault/src/index"
import { addConnector } from "../src"
import { serveExtend, type Served } from "../src/bridge"
import { extendOver } from "../src/line"
import { clean as cleanFolders, folder, grant } from "./connect/help"
import { workshop } from "./grow/help"
import { clean, factory, value } from "./plugins/help"
import { registry } from "../bin/stage"

const KEY = "made-up-key-4711", owner = "person:owner" as const, open: (() => Promise<unknown> | void)[] = []
afterEach(async () => { for (const close of open.splice(0).reverse()) await close(); clean(); cleanFolders() })

const GRANT = grant(1)
async function service() {
  const { where } = await factory(), house = registry(KEY), at = folder(), vault = await openVault({ folder: join(at, "vault"), key: privateFile(join(at, "vault")), given: null, inside: [house.url] }), path = join(at, "line", "x.sock")
  open.push(() => house.stop(), () => vault.close())
  const served: Served = await serveExtend({ where, vault, inside: [house.url], container: async () => { throw new Error("there are no containers here") } }, path)
  open.push(() => served.close())
  const { whole } = served
  await vault.add({ name: "HOUSE_NPM", kind: "key", owner: { kind: "factory", factory: whole.factory }, purpose: "Packages.", place: { in: "file" }, hosts: ["127.0.0.1"], factories: null, endsAt: null }, KEY, owner)
  const connected = async (tools: Record<string, "read" | "ask">): Promise<void> => {
    const entry = { url: `${house.url}/npm`, "x-daychain": { from: "npm", key: { secret: "HOUSE_NPM", put: { header: "authorization", before: "Bearer " } }, tools } }
    const { toApprove } = value(await whole.apply(value(await addConnector(where, { name: "house", from: null, entry, tried: await whole.try({ name: "house", entry }, "person:owner") }))))
    if (toApprove) value(await whole.approve({ digest: toApprove, by: owner, via: "app" }))
  }
  return { served, whole, vault, house, path, connected }
}
async function engine(path: string, project: string, first: object): Promise<{ first: any; ask(order: object): Promise<any>; end(): Promise<void> }> {
  const child = Bun.spawn([process.execPath, "--no-install", join(import.meta.dir, "bridge-engine.ts"), path, project], { stdin: "pipe", stdout: "pipe", stderr: "inherit" }), lines = child.stdout.pipeThrough(new TextDecoderStream()).getReader()
  let left = ""
  const read = async (): Promise<any> => { while (!left.includes("\n")) { const { value: part, done } = await lines.read(); if (done) return null; left += part } const at = left.indexOf("\n"), text = left.slice(0, at); left = left.slice(at + 1); return JSON.parse(text) }
  const write = (value: object): void => { child.stdin.write(`${JSON.stringify(value)}\n`); void child.stdin.flush() }
  open.push(async () => { child.kill(); await child.exited })
  write(first)
  return { first: await read(), ask: async order => { write(order); return read() }, async end() { child.kill(); await child.exited } }
}

test("an engine finds the tools of its sessions, uses them, and never has the key", async () => {
  const at = await service()
  await at.connected({ get_package: "read" })
  const one = await engine(at.path, "acme/todo", { token: at.served.token })
  expect(one.first).toEqual({ ready: true })
  expect(await one.ask({ attempt: 7 })).toEqual({ names: ["house.get_package", "missing"] })
  expect(await one.ask({ attempt: 8, role: "reviewer" })).toEqual({ names: ["missing"] })
  const { answer } = await one.ask({ attempt: 7, call: "house.get_package", args: { name: "plant-names" } })
  expect(answer.isError).toBe(false)
  expect(answer.text).toContain("plant-names 1.2.0")
  expect(at.house.got).toEqual([{ path: "/npm/plant-names/latest", right: true, key: true }])
  expect((await one.ask({ env: true })).env).not.toContain(KEY)
  expect(at.vault.record({ secret: "HOUSE_NPM", limit: 1 }).uses[0]).toMatchObject({ role: "coder", task: "acme/todo:T1", result: 200 })
  // Taken away in the service, gone in the engine.
  await at.whole.close()
  expect((await one.ask({ attempt: 7, call: "house.get_package", args: { name: "plant-names" } })).answer.isError).toBe(true)
}, 30_000)

test("two projects of one factory with the same numbers do not get into each other's way", async () => {
  const at = await service()
  await at.connected({ get_package: "ask" })
  const [one, two] = await Promise.all([engine(at.path, "acme/todo", { token: at.served.token }), engine(at.path, "acme/site", { token: at.served.token })]), order = { attempt: 1, call: "house.get_package", args: { name: "plant-names" } }
  const first = await one.ask(order), second = await two.ask(order)
  expect(first.answer.text).toContain("A person is asked about this (O1)")
  expect(second.answer.text).toContain("A person is asked about this (O2)")
  // Each question goes to the engine whose agent asked, with the numbers of that engine.
  expect(first.told).toMatchObject([{ asked: { id: "O1", attempt: 1, task: "T1", goal: "G1" }, card: 'Let an agent use "get_package" at house?' }])
  expect(second.told).toMatchObject([{ asked: { id: "O2", attempt: 1, task: "T1" } }])
  expect(at.house.got).toEqual([])
  expect(await one.ask({ settle: "O1" })).toMatchObject({ id: "O1", state: "done", task: "T1" })
  expect(at.house.got).toHaveLength(1)
  expect(await one.ask({ answers: "T1" })).toMatchObject([{ id: "O1", state: "done" }])
  expect(await two.ask({ answers: "T1" })).toEqual([])
}, 30_000)

test("what agents of an engine miss is made by that engine", async () => {
  const at = await service(), one = await engine(at.path, "acme/todo", { token: at.served.token })
  for (const [attempt, task] of [[1, "T1"], [2, "T1"], [3, "T2"]]) await one.ask({ attempt, task, call: "missing", args: { kind: "knowledge", what: "I did not know how release notes are written here.", instead: "I guessed.", minutes: 5 } })
  expect(at.whole.grow.wishes()).toMatchObject([{ tasks: 2, state: "collecting" }])
  expect(await at.whole.grow.work(null)).toMatchObject({ kind: "skill", trial: { runs: [{ task: "acme/todo:T2" }, { task: "acme/todo:T1" }] }, goesIn: { kind: "by_itself" } })
  expect(at.whole.resolution().inForce!.crew.coder.skills.map(skill => skill.name)).toContain("release-notes")
  // Without its engine nobody makes anything, and nothing breaks.
  await one.end()
  await Bun.sleep(50)
  expect(at.whole.grow.missing({ attempt: 0, task: null, role: "coder", kind: "knowledge", what: "Something else that is missing here.", instead: "", minutes: 0, afterStrangers: false }).id).toBeTruthy()
  expect(await at.whole.grow.work("W2").then(() => "made", (error: Error) => error.message)).toContain("does not run")
}, 30_000)

test("nobody gets in without the token, and only this user can open the line", async () => {
  const at = await service(), side = { project: "acme/todo", about: () => ({ goal: null, person: null, strangers: true }), ask: async () => "Q1", keep: async () => "", workshop: workshop().shop }
  expect(statSync(at.path).mode & 0o777).toBe(0o600)
  expect(await extendOver(at.path, "wrong", side).then(() => "in", (error: Error) => error.message)).toBe("This line is not for you.")
  // Without a word of who it is, nothing else is answered either.
  const said = await new Promise<string>(done => { const socket = connect(at.path); let text = ""; socket.on("data", part => { text += part; if (text.includes("\n")) socket.destroy() }); socket.on("close", () => done(text)); socket.write('{"id":1,"call":"tools","args":{}}\n') })
  expect(said).toContain('There is no \\"tools\\" here.')
  const broken = await new Promise<string>(done => { const socket = connect(at.path); socket.on("close", () => done("closed")); socket.on("error", () => {}); socket.write("this is no message\n") })
  expect(broken).toBe("closed")
  const mine = await extendOver(at.path, at.served.token, side)
  expect(await mine.tools(GRANT)).toHaveLength(1)
  // A service that hangs holds no session up.
  const hangs = createServer(socket => socket.once("data", () => socket.write('{"id":1,"value":null}\n'))), stuck = `${at.path}2`
  await new Promise<void>(done => hangs.listen(stuck, done))
  open.push(() => void hangs.close())
  const slow = await extendOver(stuck, "any", side, 50), began = Date.now()
  expect([await slow.tools(GRANT), await slow.answers("T1", { attempt: 1, role: "coder" })]).toEqual([[], []])
  expect(Date.now() - began).toBeLessThan(2_000)
  slow.close()
  await at.served.close()
  expect(await mine.tools(GRANT)).toEqual([])
}, 30_000)
