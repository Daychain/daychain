// From a packed version to one that is offered, with a stand-in for the server and
// for the user tester. What the server has no room for says nothing about a version.

import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Order, OrderReport, PlaceState, Release, Target } from "../contract"
import { createPrepare, openShelf, trialPlace, waitFor } from "../src/prepare"
import { Later } from "../src/words"
import { FINE, placeOf, releaseOf } from "./world"

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })

/** `answers`: what comes out of the orders whose number begins like this, one after the other. The last one stays. */
function open(answers: Record<string, Partial<OrderReport>[]> = {}, verdicts: ("pass" | "fail" | "unproven")[] = ["pass"]) {
  const home = mkdtempSync(join(tmpdir(), "dc-prepare-")), shelf = openShelf(home), orders: Order[] = [], reports = new Map<string, OrderReport>(), runs = new Map<string, string>([["acme.shop.live", "1"]])
  folders.push(home)
  let used = () => {}, away = 0
  const door = () => { if (away > 0) { away--; throw new Later("The keeper does not answer. Its service may be stopped.") } }
  const release: Release = { ...releaseOf("2"), state: "checking", proof: { tried: null, clean: true, rehearsal: null } }
  shelf.put({ ...releaseOf("1"), state: "live" })
  shelf.put(release)
  const target: Target = {
    ref: { kind: "server", at: "here" }, look: async () => ({ at: 1, ok: true, lines: [], system: null, ports: [], can: {} as never }), bring: async () => {},
    async order(order) {
      door()
      orders.push(order)
      const list = Object.entries(answers).find(([name]) => order.id.startsWith(name))?.[1], more = list && (list.length > 1 ? list.shift()! : list[0]!), report: OrderReport = { id: order.id, place: order.place, state: "done", steps: [], says: "", needs: null, again: false, found: order.do === "rehearse" ? { rehearsal: FINE, data: { kind: "adds", says: ["A new field."], loses: [] } } : null, ...more }
      reports.set(order.id, report)
      if (report.state === "done") { if (order.do === "trial") runs.set(order.place, order.release.id); if (order.do === "remove") runs.delete(order.place) }
      return report
    },
    report: async id => { door(); return reports.get(id) ?? null }, state: async place => (runs.has(place) ? ({ place, release: runs.get(place)!, with: null } as PlaceState) : null), async *events() {}, logs: async () => [{ at: 1, release: "2", service: "web", from: "err", text: "TypeError" }], close: async () => {},
  }
  const prepare = createPrepare({
    factory: "acme", shelf, trials: target, trialUrl: place => `http://${place}/`, hand: async () => ({ secrets: new Map() }), now: () => 1_000, image: async () => ({ content: release.content, how: release.how, bytes: 1, processor: "amd64" }),
    workshop: { drivers: [], approvedHosts: [], checkout: async () => { throw new Error("not built again") }, recipe: async () => { throw new Error("not built again") }, values: async () => [], test: async ({ revision }) => { used(); return { run: { id: "run", revision, startedAt: 1, endedAt: 2, model: "none", cost: 0, verdicts: verdicts.map((result, i) => ({ assertion: `A${i}`, result, observed: "", evidence: [] })), evidence: [], discovered: [] }, titles: new Map([["A0", "Paying"]]) } } },
  })
  const run = () => prepare({ id: "2", name: "Two", project: "shop", commit: release.commit, goals: [], place: placeOf(), target, signal: new AbortController().signal, onStep: () => {} })
  return { run, orders, runs, shelf, trial: trialPlace("acme", "shop", "2"), whileUsed(work: () => void) { used = work }, target, reports, /** The keeper does not answer so many times. */ goneFor(times: number) { away = times } }
}
const dos = (orders: Order[]) => orders.map(order => order.do)

test("a version that passes is offered, and its trial stays for as long as somebody can say yes", async () => {
  const w = open(), release = await w.run()
  expect(release).toMatchObject({ state: "ready", data: { kind: "adds" }, proof: { tried: { passed: 1 }, rehearsal: FINE } })
  expect(w.runs.get(w.trial)).toBe("2")
  expect((w.orders.find(order => order.do === "trial") as Extract<Order, { do: "trial" }>).until).toBe(1_000 + 8 * 86_400_000)
})
test("one that does not pass gives its memory back, and its last lines stay", async () => {
  const w = open({}, ["fail"])
  expect(await w.run()).toMatchObject({ state: "not_ready", why: "This does not work: Paying.", log: [{ text: "TypeError" }] })
  expect(w.runs.has(w.trial)).toBe(false)
  expect(dos(w.orders).at(-1)).toBe("remove")
})
test("no room for the trial is no verdict: it goes on later from where it was", async () => {
  const none = { state: "undone" as const, again: true, says: "There is not enough memory on this server." }, w = open({ "old-": [none, none, { state: "done" }] })
  for (const _ of [1, 2]) expect(w.run()).rejects.toBeInstanceOf(Later)
  await Bun.sleep(10)
  expect(w.shelf.get("shop", "2")).toMatchObject({ state: "checking", why: "There is not enough memory on this server. It is tried again later." })
  expect(await w.run()).toMatchObject({ state: "ready", why: "" })
})
test("no room for the rehearsal is no verdict either, and what was tried does not have to be tried again", async () => {
  const w = open({ "rehearse-": [{ state: "undone", again: true, found: null, says: "The copy of the data needs 900 MB." }, {}] })
  expect(w.run()).rejects.toBeInstanceOf(Later)
  await Bun.sleep(10)
  const trials = dos(w.orders).filter(kind => kind === "trial").length
  expect((await w.run()).state).toBe("ready")
  expect(dos(w.orders).filter(kind => kind === "trial").length).toBe(trials)
})
test("waiting for room does not use up the tries", async () => {
  const w = open({ "old-": [{ state: "undone", again: true, says: "No room." }] })
  for (let i = 0; i < 60; i++) await expect(w.run()).rejects.toBeInstanceOf(Later)
  expect(w.shelf.get("shop", "2")!.state).toBe("checking")
})
test("a keeper that does not answer says nothing about the version", async () => {
  const w = open()
  w.goneFor(1)
  await expect(w.run()).rejects.toBeInstanceOf(Later)
  expect(w.shelf.get("shop", "2")).toMatchObject({ state: "checking", why: expect.stringContaining("The keeper does not answer.") })
  expect((await w.run()).state).toBe("ready")
})
test("whoever waits for an order does not notice that the keeper starts anew, and hears when it stays away", async () => {
  const w = open(), signal = new AbortController().signal
  w.reports.set("x", { id: "x", place: "acme.shop.live", state: "done", steps: [], says: "Done.", needs: null, again: false, found: null })
  w.goneFor(2)
  expect((await waitFor(w.target, "x", signal)).says).toBe("Done.")
  w.goneFor(1_000)
  await expect(waitFor(w.target, "x", signal, 300)).rejects.toThrow("The keeper does not answer.")
})
test("a trial that ends while it is used says nothing about the version", async () => {
  const w = open({}, ["fail"])
  w.whileUsed(() => w.runs.delete(w.trial))
  await expect(w.run()).rejects.toBeInstanceOf(Later)
  expect(w.shelf.get("shop", "2")).toMatchObject({ state: "checking", why: expect.stringContaining("because its memory was needed") })
})
