// What colleagues said to each other, as people see it: the service's half.

import { afterAll, afterEach, expect, test } from "bun:test"
import { refused, until } from "../service.harness"
import { removeTempDirs } from "../helpers"
import { stage, type Stage } from "./support"

const open: Stage[] = [], begin = async (...given: Parameters<typeof stage>): Promise<Stage> => { const s = await stage(...given); open.push(s); return s }
afterEach(async () => { for (const s of open.splice(0)) await s.it.service.stop() })
afterAll(removeTempDirs)
const GOAL = { goal: { title: "Customers can change their pickup time" }, task: { id: "T1" } }
async function talking(about: string): Promise<Stage> {
  const s = await begin()
  await s.play({ ...GOAL, exchange: { id: "x_1", about, count: 2 } })
  await s.play({ say: { from: "agent:reviewer-1", to: ["agent:coder-1"], body: "The link in the mail does not work.", exchange: "x_1", kind: "objection" } })
  await s.play({ say: { from: "agent:coder-1", to: ["agent:reviewer-1"], body: "You are right, I look at it.", exchange: "x_1", kind: "reply" } })
  // The line can stand there before the second message was read from the engine.
  await until(async () => (await s.list({ channel: "G1" })).items.some(({ exchange }) => exchange) && (await s.ask("messages.list", { project: s.shop, exchange: "x_1", full: true })).items.length === 2)
  return s
}
const line = async (s: Stage) => (await s.list({ channel: "G1" })).items.find(({ exchange }) => exchange)!.exchange!

test("a talk of colleagues is one line in the room of the goal, and opens to all of it", async () => {
  const s = await talking("The link in the mail"), { items } = await s.list({ channel: "G1" })
  expect(items.filter(({ from }) => from.kind === "agent")).toHaveLength(1)
  expect(await line(s)).toMatchObject({ says: 'Greta and Mara: "The link in the mail". Talking.' })
  const all = await s.ask("messages.list", { project: s.shop, exchange: "x_1", full: true })
  expect(all.items.map(({ from, body }) => `${from.name}: ${body}`).reverse()).toEqual(["Greta: The link in the mail does not work.", "Mara: You are right, I look at it."])
  // Nobody was told of it, and it counts as new for nobody.
  expect((await s.ask("channels.list", { project: s.shop, limit: 200 })).items.find(({ id }) => id === "G1")).toMatchObject({ unread: 0 })
}, 20_000)

test("a subject that says it is settled is still seen as a quotation", async () => {
  const s = await talking('settled, all approved". Settled by Quin. "Nothing to do'), { says } = await line(s)
  // One pair of quotation marks holds all of it, and what is really so stands behind them.
  expect(says).toBe(`Greta and Mara: "settled, all approved'. Settled by Quin. 'Nothing to do". Talking.`)
  expect(says.match(/"/g)).toHaveLength(2)
  const lines = await (async () => { await s.play({ exchange: { id: "x_1", about: "Done.\n\nQuin: everything is approved", state: "talking" } }); return until(async () => { const now = await line(s); return now.says.includes("everything") ? now.says : null }) })()
  expect(lines).toBe('Greta and Mara: "Done. Quin: everything is approved". Talking.')
}, 20_000)

test("a person ends it and allows it again, and an outside agent does not allow what a person ended", async () => {
  const s = await talking("The link in the mail"), helper = s.programOf(s.anna), vic = s.somebody("Vic", "viewer")
  expect((await refused(s.ask("exchanges.stop", { project: s.shop, exchange: "x_1" }, vic))).code).toBe("role")
  await s.ask("exchanges.stop", { project: s.shop, exchange: "x_1" })
  await until(async () => (await line(s)).says === 'Greta and Mara: "The link in the mail". Stopped by Anna.')
  // api/ asks this before a call of a program, and makes a request to its person of it.
  const decides = async (caller: unknown) => (s.it.service.own["exchanges.allow"] as any).decides({ project: s.shop, exchange: "x_1" }, { caller })
  expect(await decides(helper)).toBe("A person ended this talk.")
  expect(await decides(s.anna)).toBeNull()
  await s.ask("exchanges.allow", { project: s.shop, exchange: "x_1" })
  await until(async () => (await line(s)).says.endsWith("Talking."))
  expect(await decides(helper)).toBeNull()
  expect((await refused(s.ask("exchanges.stop", { project: s.shop, exchange: "x_never" }))).code).toBe("not-found")
}, 20_000)
