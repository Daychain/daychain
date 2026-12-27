// Addresses for reports in the whole service: over its real port, through a restart, and gone with their project. And the one question of the list of
// improvements, which counts wherever it is said how much waits.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { HEADERS, PROTOCOL } from "../../shell/connect/contract/client-contract"
import { removeTempDirs } from "./helpers"
import { type Harness, harness, running, until } from "./service.harness"

let it: Harness, project = ""
beforeAll(async () => { it = harness({ settings: { name: "Garden shop" } }); await it.service.up; project = await running(it) }, 30_000)
afterAll(async () => { await it.service.stop(); removeTempDirs() })
const post = (path: string, key: string | null, body: object, headers: Record<string, string> = {}) => fetch(`${it.service.url}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(key === null ? {} : { authorization: `Bearer ${key}` }), ...headers }, body: JSON.stringify(body) })
const waiting = async () => (await it.call("projects.list", {})).items.find(({ id }) => id === project)!.waiting

test("what is sent to the port of the service becomes a report, and the address is there after a restart", async () => {
  const { inlet, secret } = await it.call("inlets.create", { project, name: "Monitor" }), path = `/in/${inlet.id}`
  expect(inlet).toMatchObject({ url: `${it.service.url}${path}`, reach: expect.stringContaining("Only this computer") })
  expect((await post(path, secret, { title: "The shop does not answer" })).status).toBe(202)
  // A form on another site is just what this is for. Everywhere else that is refused.
  expect((await post(path, secret, { title: "No fish" }, { origin: "https://shop.example.com" })).status).toBe(202)
  expect([(await post(path, null, { title: "Mine" })).status, (await post(path, "guess", { title: "Mine" })).status, (await post("/in/in_nothere", secret, { title: "Mine" })).status, (await fetch(`${it.service.url}${path}`)).status]).toEqual([401, 401, 401, 405])
  expect((await fetch(`${it.service.url}${path}`, { method: "POST", headers: { host: "evil.example", authorization: `Bearer ${secret}` }, body: "x" })).status).toBe(403)
  // The key opens this and nothing else.
  expect((await fetch(`${it.service.url}/api/me`, { headers: { authorization: `Bearer ${secret}` } })).status).toBe(401)
  await it.again()
  expect((await post(path, secret, { title: "The shop does not answer", text: "Once more." })).status).toBe(202)
  expect((await it.call("improvements.list", { project })).items.map(({ title, state, times, outside }) => [title, state, times, outside]).sort()).toEqual([["No fish", "new", 1, 1], ["The shop does not answer", "new", 2, 2]])
  expect(it.said(project).filter(line => line.action?.action?.kind === "goal.create")).toEqual([])
}, 20_000)

test("the one improvement that waits for a yes counts as something that waits", async () => {
  const onYou = async () => (await it.get("/api/summary", { [HEADERS.protocol]: String(PROTOCOL) })).waitsOnYou
  expect([await waiting(), await onYou()]).toEqual([0, 0])
  await it.call("improvements.set", { project, way: "ask" })
  // What came from outside is asked about only when somebody here has understood it.
  expect((await it.call("improvements.settings", { project })).asks).toBeNull()
  await it.call("improvements.edit", { project, improvement: "im_1", understood: true })
  expect(await it.call("improvements.settings", { project })).toMatchObject({ asks: { id: "im_1" }, asked: expect.any(Number) })
  expect([await waiting(), await onYou()]).toEqual([1, 1])
  await it.call("improvements.later", { project, improvement: "im_1" })
  expect([await waiting(), await onYou()]).toEqual([0, 0])
})

test("a project that is taken off the list takes its addresses and their keys with it", async () => {
  const { inlet, secret } = await it.call("inlets.create", { project, name: "Another" }), file = join(it.home, "api.secrets.json")
  expect(readFileSync(file, "utf8")).toContain(secret!)
  await it.call("projects.archive", { project })
  expect((await post(`/in/${inlet.id}`, secret, { title: "Late" })).status).toBe(409)
  await it.call("projects.remove", { project, name: "Garden shop" } as never)
  await until(() => !it.service.projects.rows().some(({ id }) => id === project), "The end of the project")
  expect((await post(`/in/${inlet.id}`, secret, { title: "Late" })).status).toBe(401)
  expect(existsSync(file) && readFileSync(file, "utf8").includes("inlet/")).toBe(false)
}, 20_000)
