// The list of improvements inside the whole service: its project is one of a person, its goal goes to the engine of that project, its key to the vault.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { gitHub } from "../src/loop/github-hub"
import { removeTempDirs } from "./helpers"
import { type Harness, harness, program, refused, running, until } from "./service.harness"

let it: Harness, project = ""
/** An address that nobody can have, so that nothing gets to GitHub even if the vault let it out. */
const trackers = { github: gitHub({ api: "https://api.github.invalid", timeoutMs: 2_000 }) }
beforeAll(async () => {
  it = harness({ port: null, settings: { name: "Garden shop" }, trackers })
  await it.service.up
  project = await running(it)
}, 30_000)
afterAll(async () => { await it.service.stop(); removeTempDirs() })

test("a person reports, starts it, and the engine of that project gets one goal with where it came from", async () => {
  const { improvement, is } = await it.call("signals.report", { project, kind: "fault", title: "Checkout fails with two plants", text: "The page stays empty.", severity: 2 })
  expect([is, improvement]).toMatchObject(["new", { id: "im_1", title: "Checkout fails with two plants", kind: "fault" }])
  const begun = await it.call("improvements.start", { project, improvement: "im_1" })
  expect(begun).toMatchObject({ state: "working", goal: "G1" })
  const orders = () => it.said(project).filter(line => line.action?.action?.kind === "goal.create")
  expect(orders()).toMatchObject([{ action: { actor: "person:anna", action: { title: "Repair: Checkout fails with two plants", origin: { kind: "signal" } } } }])
})

test("nothing begins by itself in a new project, and only an owner changes that", async () => {
  expect(await it.call("improvements.settings", { project })).toMatchObject({ way: "off" })
  expect(await it.call("improvements.set", { project, way: "ask" })).toMatchObject({ way: "ask" })
  expect(await it.call("improvements.settings", { project })).toMatchObject({ way: "ask" })
  expect((await refused(it.call("signals.report", { project: "of-nobody", kind: "wish", title: "More plants" }))).code).toBe("not-found")
})

test("the list is there after a restart, with who said it", async () => {
  await it.call("signals.report", { project, kind: "wish", title: "Show Latin names" }, { by: program })
  await it.again()
  const { items } = await it.call("improvements.list", { project })
  expect(items.map(({ title }) => title).sort()).toEqual(["Checkout fails with two plants", "Show Latin names"])
  const { items: said } = await it.call("signals.list", { project })
  expect(said.map(({ title, by }) => [title, by.name, by.through])).toEqual([["Show Latin names", "Anna", "Claude Code for Anna"], ["Checkout fails with two plants", "Anna", null]])
})

test("the key of the window goes by the vault, which sends it to GitHub and to nobody else", async () => {
  const connect = () => refused(it.call("issues.connect", { project, place: "garden/shop", secret: "GARDEN_ISSUES" }))
  // Nobody is asked anything as long as it cannot work.
  expect((await connect()).message).toContain("There is no key called GARDEN_ISSUES for this project in the vault.")
  await it.service.vault()!.add({ name: "GARDEN_ISSUES", kind: "key", owner: { kind: "machine" }, purpose: "Issues of the garden shop", place: { in: "file" }, hosts: ["api.github.com"], factories: [it.service.projects.factory(project)!.factory.id!], endsAt: null }, "a-value-that-no-place-knows", "person:anna")
  const { code, message } = await connect()
  expect([code, message]).toEqual(["refused", "GARDEN_ISSUES may not be sent to api.github.invalid."])
  expect(await it.call("issues.tracker", { project })).toEqual({ tracker: null })
})

test("a project that is taken off the list takes its improvements with it", async () => {
  await it.call("projects.archive", { project })
  await it.call("projects.remove", { project, name: "Garden shop" } as never).catch(error => { throw new Error(`${error.code}: ${error.message}`) })
  await until(() => !it.service.projects.rows().some(({ id }) => id === project), "The end of the project")
  expect((await refused(it.call("improvements.list", { project }))).code).toBe("not-found")
}, 20_000)
