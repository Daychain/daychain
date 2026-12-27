// The service with real factory files, the real vault and real connectors. The engine is a stand-in that opens the line with what it was given at
// its start, like the real one.

import { afterEach, expect, test } from "bun:test"
import { join } from "node:path"
import type { Extended } from "../../extend/contract"
import { registry } from "../../extend/bin/stage"
import { addConnector } from "../../extend/src/index"
import { type Harness, harness, running, until } from "./service.harness"

const KEY = "made-up-key-4711", owner = "person:anna" as const, ENTRY = (url: string) => ({ url: `${url}/npm`, "x-daychain": { from: "npm", key: { secret: "HOUSE_NPM", put: { header: "authorization", before: "Bearer " } }, tools: { get_package: "read" as const } } })
const open: (() => Promise<unknown> | void)[] = []
afterEach(async () => { for (const close of open.splice(0).reverse()) await close() })

async function begun(): Promise<{ it: Harness; id: string; house: ReturnType<typeof registry>; whole: Extended }> {
  const house = registry(KEY), it = harness({ settings: { inside: [house.url] }, engineCommand: [process.execPath, join(import.meta.dir, "stand-in/engine.ts")] })
  open.push(() => house.stop(), () => it.service.stop())
  const id = await running(it), whole = (await it.service.extend.of(it.service.projects.where(id)!))!
  await it.service.vault()!.add({ name: "HOUSE_NPM", kind: "key", owner: { kind: "factory", factory: whole.factory }, purpose: "Packages.", place: { in: "file" }, hosts: ["127.0.0.1"], factories: null, endsAt: null }, KEY, owner)
  return { it, id, house, whole }
}
const called = (it: Harness, id: string): any[] => it.said(id).filter(line => line.outside)

test("an engine of the service reaches a connector, and only as long as the approved files have it", async () => {
  const { it, id, house, whole } = await begun(), entry = ENTRY(house.url), where = it.service.projects.where(id)!
  const added = await addConnector(where, { name: "house", from: null, entry, tried: await whole.try({ name: "house", entry }, "person:owner") })
  if (!added.ok) throw new Error(JSON.stringify(added.problems))
  // The way of every other change of the files: write, then a yes.
  const { toApprove } = await it.service.projects.write(id, added.value, "Connect the house registry")
  expect(toApprove).toStartWith("sha256:")
  it.does(id, "outside")
  await it.service.engines.again(id)
  await until(() => called(it, id).length === 1, "The first call")
  expect(called(it, id)[0].outside).toEqual({ names: ["missing"], text: null })
  await it.call("approvals.give", { project: id, seen: toApprove! })
  await it.service.engines.again(id)
  await until(() => called(it, id).length === 2, "The second call")
  expect(called(it, id)[1].outside).toMatchObject({ names: ["house.get_package", "missing"], text: expect.stringContaining("plant-names 1.2.0") })
  expect(house.got.at(-1)).toEqual({ path: "/npm/plant-names/latest", right: true, key: true })
  // The engine got a way in, and no key: not in its arguments, its environment or its first line.
  expect(JSON.stringify(it.said(id))).not.toContain(KEY)
  expect(it.service.vault()!.record({ secret: "HOUSE_NPM", limit: 1 }).uses[0]).toMatchObject({ role: "coder", result: 200 })
}, 60_000)

test("a project that is put away takes its rules out of the vault, and one that comes back has them again", async () => {
  const { it, id, house, whole } = await begun(), entry = ENTRY(house.url), added = await addConnector(it.service.projects.where(id)!, { name: "house", from: null, entry, tried: await whole.try({ name: "house", entry }, "person:owner") })
  if (!added.ok) throw new Error(JSON.stringify(added.problems))
  const { toApprove } = await it.service.projects.write(id, added.value, "Connect the house registry")
  await it.call("approvals.give", { project: id, seen: toApprove! })
  const send = async (): Promise<string> => { const now = await it.service.extend.of(it.service.projects.where(id)!), tool = (await now!.tools(GRANT)).find(({ name }) => name === "house.get_package"); return tool ? (await tool.run({ grant: GRANT, computer: null, signal: AbortSignal.timeout(5_000) }, { name: "plant-names" })).text : "none" }
  expect(await send()).toContain("plant-names 1.2.0")
  await it.call("projects.archive", { project: id })
  await until(() => it.service.extend.line(whole.factory) === null, "Closing it")
  expect(await it.service.vault()!.door.hand({ factory: whole.factory, project: null, secret: "HOUSE_NPM", by: { kind: "connector", name: "house" }, role: "coder", task: null, attempt: 1, person: null }).then(() => "given", (error: { why?: string }) => error.why)).toBe("no_rule")
  await it.call("projects.restore", { project: id })
  await until(() => it.service.extend.line(whole.factory) !== null, "Opening it")
  expect(await send()).toContain("plant-names 1.2.0")
}, 60_000)
const GRANT = { attempt: 1, actor: "agent:coder-1", role: "coder", task: "T1", tools: ["tool_call"], write: [], deny: [], source: true, run: "none", sayTo: "none", memory: "none" } as const as never
