// How long visitors wait, and what they read meanwhile. A version that needs longer
// than a visitor waits is not a bad version: it goes live, and visitors read a page.

import { describe, expect, test } from "bun:test"
import { LIVE_STEPS, TIMES } from "../contract"
import { FINE, openWorld, PERSON, PLACE, releaseOf, type Act } from "./world"

const v1 = releaseOf("1"), SECOND = 1_000
async function started(acts: Record<string, Act> = {}, two = releaseOf("2")) {
  const w = openWorld(acts)
  w.add(v1, two, releaseOf("3"))
  await w.open()
  await w.carry(w.liveOrder(v1, "live-1"))
  w.order("first")
  w.history.length = 0
  return { w, two }
}
/** What visitors met, one after the other, without repeats. */
const met = (w: ReturnType<typeof openWorld>) => w.history.map(([one]) => (one!.hold ? (one!.plain ? "page" : "wait") : one!.to ? "product" : "nothing")).filter((one, i, all) => one !== all[i - 1])

describe("a version that needs its time", () => {
  test("starts slower than a visitor waits, and goes live all the same", async () => {
    const { w, two } = await started({ "2": { slow: 40 * SECOND } }), report = await w.carry(w.liveOrder(two, "live-2"))
    expect(report).toMatchObject({ state: "done", steps: expect.arrayContaining([expect.objectContaining({ step: "ready", says: "It can be used after 40 seconds." })]) })
    expect(w.running()).toEqual(["live-2-web"])
    expect(w.book.live(PLACE)!.ms).toBeGreaterThanOrEqual(40 * SECOND)
  })
  test("changes the data for longer than a visitor waits", async () => {
    const { w, two } = await started({ "2": { changes: 45 * SECOND } })
    expect((await w.carry(w.liveOrder(two, "live-2"))).state).toBe("done")
  })
  test("one that never says that it is ready is taken back after a minute", async () => {
    const { w, two } = await started({ "2": { never: true } })
    expect(await w.carry(w.liveOrder(two, "live-2"))).toMatchObject({ state: "undone", says: expect.stringContaining("did not answer within 60 seconds") })
    expect(w.running()).toEqual(["live-1-web"])
    expect(w.dataOf(PLACE).orders).toEqual(["first"])
  })
  test("a change that takes much longer than when it was tried ends, and all of it is taken back", async () => {
    const two = releaseOf("2", { rehearsal: { ...FINE, change: { ok: true, ms: 30 * SECOND, again: true } } }), { w } = await started({ "2": { changes: 91 * SECOND } }, two)
    expect(await w.carry(w.liveOrder(two, "live-2"))).toMatchObject({ state: "undone", says: expect.stringContaining("The change of the data took longer than 2 minutes.") })
    expect(w.running()).toEqual(["live-1-web"])
  })
  test("going back to a version that starts slowly works too", async () => {
    const { w, two } = await started({ "1": { slow: 35 * SECOND } })
    await w.carry(w.liveOrder(two, "live-2"))
    expect((await w.carry({ do: "back", id: "back", place: PLACE, from: "2", to: "1", data: null, by: PERSON, why: "" })).state).toBe("done")
    expect(w.running()).toEqual(["live-1-web"])
  })
})

test("whoever is in the middle of something gets half a minute to finish it", async () => {
  const says = async (open: number) => { const { w, two } = await started(); w.knobs.open = open; return (await w.carry(w.liveOrder(two, "live-2"))).steps.find(step => step.step === "hold")!.says }
  expect(await says(25 * SECOND)).toBe("Visitors wait, and the version before has ended its work.")
  expect(await says(45 * SECOND)).toContain(`What was still open after ${TIMES.drain} seconds was cut off.`)
})

describe("what visitors meet", () => {
  test("a short change-over: they wait, and get the new one", async () => {
    const { w, two } = await started()
    await w.carry(w.liveOrder(two, "live-2"))
    expect(met(w)).toEqual(["wait", "product"])
  })
  test("one that is known to take long: the page from the beginning", async () => {
    const two = releaseOf("2", { rehearsal: { ...FINE, waitMs: 48 * SECOND } }), { w } = await started({}, two), order = w.liveOrder(two, "live-2")
    expect(order.offer.wait).toBe(48)
    await w.carry(order)
    expect(met(w)).toEqual(["page", "product"])
  })
  test("one that takes longer than expected: they wait, then they read the page, then they get it", async () => {
    const { w, two } = await started({ "2": { really: 250 } })
    w.knobs.patience = 80
    w.again()
    expect((await w.carry(w.liveOrder(two, "live-2"))).state).toBe("done")
    expect(met(w)).toEqual(["wait", "page", "product"])
  })
  test("one that fails after that: the page, and then the version from before", async () => {
    const { w, two } = await started({ "2": { really: 200, page: "undefined" } })
    w.knobs.patience = 50
    w.again()
    expect((await w.carry(w.liveOrder(two, "live-2"))).state).toBe("undone")
    expect(met(w)).toEqual(["wait", "page", "product"])
    expect(w.order("later")).toBe(true)
  })
  test("two changes at once arrive in the order in which they were written down", async () => {
    const { w } = await started()
    w.knobs.setMs = [40, 0]
    const first = w.carrier.show()
    w.book.changePlace(PLACE, { wants: "stopped" })
    await Promise.all([first, w.carrier.show()])
    expect(w.routes[0]!.to).toBeNull()
  })
  test.each(LIVE_STEPS.flatMap(step => [`${step}:begun`, `${step}:done`]))("the keeper ended at %s while visitors read the page", async point => {
    const { w, two } = await started({ "2": { really: 60 } })
    w.knobs.patience = 1
    w.again()
    expect((await w.carry(w.liveOrder(two, "live-2"), point)).state).toBe("done")
    expect(w.routes[0]).toMatchObject({ hold: false, plain: false })
    expect(w.running()).toEqual(["live-2-web"])
    expect(w.dataOf(PLACE).orders).toEqual(["first"])
  })
})

test("the rehearsal measures what visitors will wait for, and what going back takes", async () => {
  const { w, two } = await started({ "1": { slow: 3 * SECOND, stops: 2 * SECOND, change: data => { data.form = 2 } }, "2": { slow: 20 * SECOND, stops: 5 * SECOND, changes: 7 * SECOND, change: data => { data.form = 1 } } })
  w.knobs.copyMs = 4 * SECOND
  const report = await w.carry({ do: "rehearse", id: "r", place: PLACE, release: two }), { rehearsal } = report.found as { rehearsal: typeof FINE }
  // The old one stops, a copy, the change, and the new one starts.
  expect(rehearsal.waitMs).toBeGreaterThanOrEqual((2 + 4 + 7 + 20) * SECOND)
  expect(rehearsal.waitMs).toBeLessThan(36 * SECOND)
  // The new one stops, a copy of now, and the old one starts. Putting a copy back takes no time in this world.
  expect(rehearsal.backMs).toBeGreaterThanOrEqual((5 + 4 + 3) * SECOND)
  expect(rehearsal.backMs).toBeLessThan(15 * SECOND)
})
