// The same calls on a server, where the service has no right to make a copy or to exchange its program: it writes down what it wants, and the
// administrator's command does it. Here the test is that command. What it does itself is tried in linux/test/exchange/asked.test.ts.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Ask, asksIn, programFile, readAsks, writeKnown, writeSaid } from "../../../linux/src/asked/ask"
import { NEW as CALLS } from "../../../linux/src/asked/side"
import { Computer, NEW, OLD, programs, programsGone } from "./world"

let made = ""
const all: Computer[] = [], roots: string[] = []
beforeAll(async () => { made = await programs() }, 120_000)
afterAll(async () => { for (const it of all) await it.over(); for (const root of roots) rmSync(root, { recursive: true, force: true }); await programsGone() }, 120_000)

/** The folders as server:install makes them. */
function server(): { it: Computer; data: string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "dx-server-"))), data = join(root, "acme")
  roots.push(root)
  mkdirSync(join(data, "data-1"), { recursive: true })
  symlinkSync("data-1", join(data, "live"))
  const it = new Computer(made, join(data, "live"))
  all.push(it)
  it.settings({ admin: join(root, "admin.sock") })
  return { it, data }
}
async function asked(data: string, word: Ask["word"]): Promise<Ask> {
  for (const end = Date.now() + 30_000; Date.now() < end; await Bun.sleep(50)) { const found = readAsks(data).find(ask => ask.word === word); if (found) return found }
  throw new Error(`Nobody asked for ${word}.`)
}
const known = (data: string, copies: string[], wayBack: { version: string; at: number } | null = null): void => {
  mkdirSync(asksIn(data), { recursive: true })
  writeKnown(data, { v: 1, backups: "/var/backups/daychain/acme", copies: copies.map((id, n) => ({ id, made: 1_000 - n, bytes: 5, version: OLD, opened: 1_000, wrong: null })), wayBack })
}

test("a server that was set up before this could be asked for says what its administrator does", async () => {
  const { it } = server()
  it.start()
  await it.up()
  await expect(it.yes("backups.create", {})).rejects.toThrow("Its administrator types once: sudo daychain server:install")
}, 60_000)

test("a copy and an update are asked for in the folder, and the job goes on in the service that comes after", async () => {
  const { it, data } = server()
  known(data, ["2026-12-26-030000"])
  it.publish(NEW)
  it.start()
  await it.up()
  // It calls the server as soon as it runs, so that the list is right.
  expect(existsSync(join(asksIn(data), CALLS))).toBe(true)
  expect(await it.call("backups.list", {})).toMatchObject({ data: { items: [{ id: "2026-12-26-030000", where: "/var/backups/daychain/acme/2026-12-26-030000" }] } })

  const copy = await it.yes("backups.create", {}), first = await asked(data, "backup")
  expect(first).toMatchObject({ keep: 14 })
  writeSaid(data, first.id, { v: 1, says: "The copy is being made.", part: 0.4, ended: null, result: null, error: null })
  for (const end = Date.now() + 5_000; ; await Bun.sleep(50)) { const now = await it.call("jobs.get", { job: copy.id }); if (now.got === "data" && now.data.says === "The copy is being made.") break; if (Date.now() > end) throw new Error("The job does not say how far it is.") }
  known(data, ["2026-12-27-030000", "2026-12-26-030000"])
  const done = { opened: true, keys: "none", backup: "2026-12-27-030000" }
  writeSaid(data, first.id, { v: 1, says: "The copy is whole.", part: 1, ended: 2_000, result: done, error: null })
  expect(await it.end(copy.id)).toMatchObject({ state: "done", says: "The copy is whole.", result: done })
  expect(readAsks(data)).toEqual([])

  const update = await it.yes("updates.install", { version: NEW }), before = await asked(data, "backup")
  writeSaid(data, before.id, { v: 1, says: "The copy is whole.", part: 1, ended: 3_000, result: done, error: null })
  const second = await asked(data, "update")
  // The program lies beside it, whole, and the service itself has changed nothing.
  expect(second).toMatchObject({ version: NEW, was: { version: OLD, data: "data-1" } })
  expect(readFileSync(programFile(data, second.id)).equals(readFileSync(join(made, NEW)))).toBe(true)
  expect(await it.version()).toBe(OLD)
  // A change would be lost between the two, so none is taken now.
  expect(await it.call("factory.rename", { name: "Later" })).toMatchObject({ got: "problem", problem: { code: "not-now" } })
  // The administrator's command: it stops the service, exchanges the program and starts it.
  await it.stop()
  it.start(NEW)
  expect(await it.up()).toBe(NEW)
  const { got } = await it.call("jobs.get", { job: update.id })
  expect(got).toBe("data")
  known(data, ["2026-12-27-030000"], { version: OLD, at: Date.now() })
  writeSaid(data, second.id, { v: 1, says: `The factory runs Daychain ${NEW}.`, part: 1, ended: 4_000, result: { from: OLD, to: NEW }, error: null })
  expect(await it.end(update.id)).toMatchObject({ state: "done", result: { from: OLD, to: NEW } })
  expect(readAsks(data)).toEqual([])
  expect(existsSync(programFile(data, second.id))).toBe(false)
  expect(await it.call("updates.go_back", {}, { try: true })).toMatchObject({ got: "try", trial: { possible: true } })
}, 120_000)
