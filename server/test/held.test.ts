// The hold that putting back a copy lays on the whole factory, where no engine runs that could say it or take it away.

import { afterAll, afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createApi } from "../../api/src/index"
import { removeTempDirs } from "./helpers"
import { type Harness, harness, sayYes, until } from "./service.harness"

const open: Harness[] = []
afterEach(async () => { for (const it of open.splice(0)) await it.service.stop() })
afterAll(removeTempDirs)

test("a factory that was put back says so in a project that is not set up, and an owner lets it go on", async () => {
  const it = harness({ createApi, syncEveryMs: 20, settings: { name: "Garden shop" } }), restored = join(it.home, "holds", "restored")
  open.push(it)
  await it.service.up
  const { book } = it.service.people, owner = book.addDevice(book.firstOwner("Olive").person.id, { name: "Laptop", surface: "browser", way: "here", login: null }, null).token
  const ask = async (method: "GET" | "POST", path: string, { body }: { body?: object } = {}): Promise<{ status: number; body: any }> => {
    const answer = await fetch(`${it.service.url}/api/v1${path}`, { method, headers: { authorization: `Bearer ${owner}`, "content-type": "application/json", ...(method === "POST" && { "idempotency-key": crypto.randomUUID() }) }, ...(method === "POST" && { body: JSON.stringify(body ?? {}) }) })
    return { status: answer.status, body: await answer.json() }
  }
  const { id: job, project } = (await ask("POST", "/projects", { body: { name: "Garden shop" } })).body
  await until(async () => (await ask("GET", `/jobs/${job}`)).body.state === "done", "The project")
  mkdirSync(join(it.home, "holds"), { recursive: true })
  writeFileSync(restored, "")

  const held = [{ reason: "restored", liftedBy: "owner", says: expect.stringContaining("put back") }]
  expect((await ask("GET", `/projects/${project}`)).body.holds).toMatchObject(held)
  // What the service itself answers after a change says it too.
  expect((await it.call("projects.rename", { project, name: "Garden centre" })).holds).toMatchObject(held)
  expect((await ask("GET", "/status")).body.waiting).toContainEqual(expect.objectContaining({ do: `daychain resume ${project} --lifts restored` }))

  // It takes a person's yes, and nothing happens before that.
  const asked = await ask("POST", "/work/resume", { body: { lifts: ["restored"] } })
  expect([asked.status, asked.body.state, existsSync(restored)]).toEqual([202, "open", true])
  await sayYes(ask, { error: `daychain confirm ${asked.body.code}` })
  expect(existsSync(restored)).toBe(false)
  expect((await ask("GET", `/projects/${project}`)).body.holds).toEqual([])
}, 60_000)
