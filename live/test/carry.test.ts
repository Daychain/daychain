// Going live and back, with the program ended at every point where that could hurt.

import { describe, expect, test } from "bun:test"
import { LIVE_STEPS, type Order } from "../contract"
import { FINE, openWorld, PERSON, PLACE, placeOf, releaseOf } from "./world"

const ACTS = { "1": { form: 1, change: (data: { form: number }) => { data.form = Math.max(data.form, 1) } }, "2": { form: 2, change: (data: { form: number }) => { data.form = 2 } }, "3": { starts: false, change: (data: { form: number }) => { data.form = 9 } }, "4": { page: "undefined", change: (data: { form: number }) => { data.form = 9 } }, "5": { change: () => { throw new Error("no") } } }
const [v1, v2, v3, v4, v5] = [releaseOf("1"), releaseOf("2", { data: { kind: "breaks", says: ["The field goes away."], loses: [] } }), releaseOf("3"), releaseOf("4"), releaseOf("5")]
async function started() {
  const w = openWorld(ACTS)
  w.add(v1, v2, v3, v4, v5)
  await w.open()
  expect((await w.carry(w.liveOrder(v1, "live-1"))).state).toBe("done")
  expect(w.order("first")).toBe(true)
  return w
}
const POINTS = [...LIVE_STEPS.flatMap(step => [`${step}:begun`, `${step}:done`]), "hold:shown", "copy:made", "change:running", "switch:written", "rest:stopped"]

test("a first version goes live, and the place remembers it", async () => {
  const w = await started()
  expect(w.running()).toEqual(["live-1-web"])
  expect(w.book.place(PLACE)!.place.first).toBeNumber()
  expect(w.routes[0]).toMatchObject({ place: PLACE, hosts: [`${PLACE}.localhost`, "shop.test"], hold: false, to: { address: "10.213.0.6", port: 3000 } })
})

describe("whoever ends the keeper, one version runs and every order is there", () => {
  test.each(POINTS)("a new version, ended at %s", async point => {
    const w = await started(), report = await w.carry(w.liveOrder(v2, "live-2"), point)
    expect(w.seen).toContain(point)
    expect(report.state).toBe("done")
    expect(w.running()).toEqual(["live-2-web"])
    expect(w.dataOf(PLACE)).toEqual({ form: 2, orders: ["first"] })
    expect(w.routes[0]!.hold).toBe(false)
  })
  test.each([...POINTS.slice(0, POINTS.indexOf("ready:done")), "undo:begun", "undo:cleared", "undo:restored", "undo:written", "undo:done"])("one that does not start, ended at %s", async point => {
    const w = await started(), report = await w.carry(w.liveOrder(v3, "live-3"), point)
    expect(report).toMatchObject({ state: "undone", says: expect.stringContaining("stopped by itself while starting") })
    expect(w.running()).toEqual(["live-1-web"])
    expect(w.dataOf(PLACE)).toEqual({ form: 1, orders: ["first"] })
    expect(w.order("later")).toBe(true)
  })
  test.each([...POINTS.filter(point => point !== "change:running"), "change:restored"])("going back with the data, ended at %s", async point => {
    const w = await started()
    await w.carry(w.liveOrder(v2, "live-2"))
    w.order("after the change")
    const copy = w.book.runs(PLACE).at(-1)!.copy!, report = await w.carry({ do: "back", id: "back", place: PLACE, from: "2", to: "1", data: { copy }, by: PERSON, why: "" }, point)
    expect(report.state).toBe("done")
    expect(w.running()).toEqual(["live-1-web"])
    expect(w.dataOf(PLACE)).toEqual({ form: 1, orders: ["first"] })
    // What came in later is not lost. It is set aside.
    expect([...w.copies.values()].map(one => one.orders)).toContainEqual(["first", "after the change"])
  })
})

describe("between the end of the keeper and its new start", () => {
  const nothing = new Map<string, string>()
  test("an order that comes in after everything was taken back is not thrown away", async () => {
    const w = await started()
    let taken = false
    expect((await w.carry(w.liveOrder(v3, "live-3"), "undo:done", nothing, () => { taken = w.order("later") })).state).toBe("undone")
    expect(taken).toBe(true)
    expect(w.dataOf(PLACE).orders).toEqual(["first", "later"])
  })
  test.each(["start:done", "ready:done", "look:done", "switch:written", "after:begun", "rest:begun"])("the server was off, at %s: the new version is started again", async point => {
    const w = await started()
    expect((await w.carry(w.liveOrder(v2, "live-2"), point, nothing, w.powerOff)).state).toBe("done")
    expect(w.running()).toEqual(["live-2-web"])
  })
  test("a change of which nobody knows how far it came begins again from the copy", async () => {
    const w = openWorld({ "1": {}, "2": { change: data => { data.form++ } } })
    w.add(v1, v2)
    await w.open()
    await w.carry(w.liveOrder(v1, "live-1"))
    await w.carry(w.liveOrder(v2, "live-2"), "change:running", nothing, () => { w.powerOff(); w.boxes.delete(`dc-live-${PLACE}-2-change`) })
    expect(w.dataOf(PLACE).form).toBe(1)
    expect(w.running()).toEqual(["live-2-web"])
  })
})

test("a wrong page and a change that fails stop before the switch", async () => {
  const w = await started()
  expect(await w.carry(w.liveOrder(v4, "live-4"))).toMatchObject({ state: "undone", says: expect.stringContaining('"Basket" was not on it') })
  expect(await w.carry(w.liveOrder(v5, "live-5"))).toMatchObject({ state: "undone", says: expect.stringContaining("ended with an error") })
  expect(w.running()).toEqual(["live-1-web"])
  expect(w.dataOf(PLACE)).toEqual({ form: 1, orders: ["first"] })
})

test("the same order twice is done once, and another one with its number is refused", async () => {
  const w = await started(), order = w.liveOrder(v2, "live-2")
  await w.carry(order)
  w.order("later")
  expect((await w.carry(order)).state).toBe("done")
  expect(w.book.runs(PLACE).length).toBe(2)
  expect(() => w.carrier.take({ ...order, id: "live-2", place: PLACE, release: v1 } as Order, new Map(), "acme")).toThrow("Another order has this number already.")
})

test("going back does not lose data without the owner's word, and says so", async () => {
  const w = await started()
  await w.carry(w.liveOrder(v2, "live-2"))
  const back = (id: string, more: object) => w.carry({ do: "back", id, place: PLACE, from: "2", to: "1", data: null, by: PERSON, why: "", ...more } as Order)
  expect(await back("b1", {})).toMatchObject({ state: "undone", says: expect.stringContaining("The owner has to say that") })
  expect(await back("b2", { by: "alone" })).toMatchObject({ state: "undone" })
  expect(await back("b3", { from: "1", to: "2" })).toMatchObject({ state: "undone", says: expect.stringContaining("Something else is live by now") })
  expect(w.running()).toEqual(["live-2-web"])
})

describe("what the keeper does not carry out, whatever the factory says", () => {
  const refused = async (change: (order: Extract<Order, { do: "live" }>) => Extract<Order, { do: "live" }>, says: string) => {
    const w = await started(), report = await w.carry(change(w.liveOrder(v2, "live-2")))
    expect(report).toMatchObject({ state: "undone", says: expect.stringContaining(says) })
    expect(w.running()).toEqual(["live-1-web"])
  }
  test("a yes for something else", () => refused(order => ({ ...order, offer: { ...order.offer, wait: 1 } }), "What was agreed to is not what is here now"))
  test("a yes that is too old", () => refused(order => ({ ...order, yes: { ...order.yes, at: Date.now() - 16 * 60_000 } }), "older than 15 minutes"))
  test("a yes of nobody", () => refused(order => ({ ...order, yes: { ...order.yes, by: "alone" } }), "cannot go live without a person"))
  test("a release that nobody tried", () => refused(order => ({ ...order, release: { ...order.release, proof: { ...order.release.proof, tried: null } } }), "was not tried"))
  test("a change that was not rehearsed", () => refused(order => ({ ...order, release: { ...order.release, proof: { ...order.release.proof, rehearsal: null } } }), "was not tried on a copy"))
  test("a change that did not survive a second time", () => refused(order => ({ ...order, release: { ...order.release, proof: { ...order.release.proof, rehearsal: { ...FINE, change: { ok: true, ms: 1, again: false } } } } }), "cannot be done twice"))
  test("a release whose data does more than the card said", () => refused(order => ({ ...order, release: { ...order.release, data: { kind: "unknown", says: [], loses: [] } } }), "not the one that was agreed to"))
  test("another image under the same name", async () => {
    const w = await started(), order = w.liveOrder(v2, "live-2")
    w.add({ ...v2, content: `sha256:${"f".repeat(64)}` })
    expect(await w.carry(order)).toMatchObject({ state: "undone", says: expect.stringContaining("not the release that was tried") })
  })
  test("a yes from before something else went live", async () => {
    const w = await started(), order = w.liveOrder(v2, "live-2")
    await w.carry(w.liveOrder(releaseOf("2"), "live-other"))
    expect(await w.carry(order)).toMatchObject({ state: "undone", says: expect.stringContaining("Something else is live by now") })
  })
  test("a place of another factory", async () => {
    const w = await started()
    expect(() => w.carrier.take({ do: "stop", id: "x", place: PLACE, by: PERSON }, new Map(), "other")).toThrow("not for a place of this factory")
    expect(() => w.carrier.take({ do: "remove", id: "y", place: PLACE, by: "alone" }, new Map(), "acme")).toThrow("Only a person can close a place.")
  })
})

test("a rehearsal says what the change does, and leaves nothing", async () => {
  const w = await started(), report = await w.carry({ do: "rehearse", id: "r", place: PLACE, release: v2 }, "change:done")
  expect(report.state).toBe("done")
  expect(report.found).toMatchObject({ data: { kind: "breaks" }, rehearsal: { change: { ok: true, again: true }, newStarts: { ok: true }, oldStarts: { ok: false, why: expect.stringContaining("error 500") } } })
  expect(w.running()).toEqual(["live-1-web"])
  expect(w.dataOf(PLACE)).toEqual({ form: 1, orders: ["first"] })
  expect(w.copies.size).toBe(0)
  expect(w.book.places().map(row => row.id)).toEqual([PLACE])
})

test("a secret is handed over with the order, and sealed before anything is written down", async () => {
  const w = openWorld(), release = releaseOf("1", { live: { secrets: ["PAY_KEY"] } })
  w.add(release)
  await w.open()
  expect(await w.carry(w.liveOrder(release, "live-1"))).toMatchObject({ state: "undone", says: expect.stringContaining("The secret PAY_KEY did not come with the order.") })
  expect((await w.carry(w.liveOrder(release, "live-1b", { at: w.now() + 1 }), "room:begun", new Map([["PAY_KEY", "a value"]]))).state).toBe("done")
  expect(JSON.stringify(w.book.db.query("SELECT body FROM ord").all())).not.toContain("a value")
})

test("an address belongs to one product", async () => {
  const w = await started()
  expect(() => w.carrier.take({ do: "settings", id: "p2", place: "acme.other.live", to: { ...placeOf(), id: "acme.other.live", project: "other" }, by: PERSON }, new Map(), "acme")).toThrow("already belongs to another product")
})
