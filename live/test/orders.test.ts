// What the keeper is told besides going live: who may ask for it, what a change of
// the settings does, which copies stay, and what gives way when room is short.

import { describe, expect, test } from "bun:test"
import type { LivePlace, Order, Release } from "../contract"
import { openWorld, PERSON, PLACE, placeOf, releaseOf, type Act } from "./world"

const HOUR = 3_600_000, DAY = 24 * HOUR, none = new Map<string, string>()
async function started(acts: Record<string, Act> = {}, place = placeOf(), more: Release[] = []) {
  const w = openWorld(acts), v1 = releaseOf("1")
  w.add(v1, releaseOf("2"), releaseOf("3"), ...more)
  await w.open(place)
  expect((await w.carry(w.liveOrder(v1, "live-1"))).state).toBe("done")
  w.order("first")
  return w
}
type World = Awaited<ReturnType<typeof started>>
let n = 0
const settings = (w: World, change: (place: LivePlace) => LivePlace, secrets = none, by: string = PERSON) => w.carry({ do: "settings", id: `set-${++n}`, place: PLACE, to: change(structuredClone(w.book.place(PLACE)!.place)), by } as Order, null, secrets)
const trial = (id: string, project = "shop", more: Partial<Extract<Order, { do: "trial" }>> = {}): Order => ({ do: "trial", id: `trial-${project}-${id}`, place: `acme.${project}.try-${id}`, release: { ...releaseOf(id), project, image: `dc-live/acme.${project}:${id}` }, settings: {}, until: Date.now() + 40 * DAY, word: null, ...more })

describe("nobody but a person changes what customers get, whatever the factory says", () => {
  const grant = (by: string, at: number, minutes = 30) => (place: LivePlace): LivePlace => ({ ...place, alone: { back: { minutes, by, at } as never, live: null } })
  test.each(["alone", "agent:builder", "", null])("an order of %p", async by => {
    const w = await started(), ask = (order: object) => () => w.carrier.take({ id: `x-${++n}`, place: PLACE, by, ...order } as never, none, "acme")
    for (const order of [{ do: "stop" }, { do: "start" }, { do: "restore", copy: "c" }, { do: "drop", copy: "c" }, { do: "remove" }, { do: "settings", to: w.book.place(PLACE)!.place }]) expect(ask(order)).toThrow("Only a person")
    if (by !== "alone") expect(ask({ do: "back", from: "1", to: "0", data: null, why: "" })).toThrow("Only a person")
    expect(w.book.place(PLACE)!.wants).toBe("running")
  })
  test("a permission has to be given by the person who asks, and just now", async () => {
    const w = await started(), refused = (change: (place: LivePlace) => LivePlace, says: string) => expect(settings(w, change)).rejects.toThrow(says)
    await refused(grant("person:somebody", w.now()), "allowed by the person who asks for it, and just now")
    await refused(grant(PERSON, w.now() - 16 * 60_000), "just now")
    await refused(grant(PERSON, w.now(), 25 * 60), "at most 24 hours")
    await refused(place => ({ ...place, alone: { back: null, live: { until: w.now() + 91 * DAY, by: PERSON, at: w.now(), hours: null } } }), "at most 90 days")
    expect((await settings(w, grant(PERSON, w.now()))).state).toBe("done")
    // It is written down now, so a later change of something else may bring it along.
    w.pass(HOUR)
    expect((await settings(w, place => ({ ...place, keep: { ...place.keep, logDays: 7 } }))).state).toBe("done")
    expect(w.book.place(PLACE)!.place).toMatchObject({ alone: { back: { minutes: 30 } }, keep: { logDays: 7 } })
  })
  test("a place keeps what it is", async () => {
    const w = await started(), refused = (change: Partial<LivePlace>, says: string) => expect(settings(w, place => ({ ...place, ...change }))).rejects.toThrow(says)
    await refused({ kind: "trial" }, "Only a place that customers use")
    await refused({ project: "other" }, "A place has a name that does not fit")
    await refused({ addresses: [{ ...placeOf().addresses[0]!, host: "acme.other.live.localhost" }] }, "address that cannot be used")
    await refused({ addresses: [placeOf().addresses[0]!, placeOf().addresses[0]!] }, "address that cannot be used")
    await refused({ keep: { logDays: 14, copies: { daily: 1e9, weekly: 0 }, releases: 2 } }, "whole number that makes sense")
    await refused({ limits: { memoryMb: -1, cpus: 1, pids: 64, diskMb: 100 } }, "limit")
  })
  test("one yes is one time", async () => {
    const w = await started(), order = w.liveOrder(releaseOf("2"), "live-2")
    await w.carry(order)
    await w.carry({ do: "back", id: "back", place: PLACE, from: "2", to: "1", data: null, by: PERSON, why: "" })
    expect(() => w.carrier.take({ ...order, id: "live-2-again" }, none, "acme")).toThrow("This yes was used already.")
  })
})

describe("new settings", () => {
  test("that do not work are taken back whole, together with everything else that was asked for", async () => {
    const w = await started(), before = structuredClone(w.book.place(PLACE)!.place)
    w.fail("1-2")
    const report = await settings(w, place => ({ ...place, settings: { MODE: "x" }, limits: { ...place.limits, memoryMb: 64 }, addresses: [{ ...place.addresses[0]!, host: "new.test" }], keep: { ...place.keep, releases: 5 } }))
    expect([report.state, report.says]).toEqual(["undone", expect.stringContaining("It runs with the settings from before, and nothing else was changed either.")])
    expect(w.book.place(PLACE)!.place).toEqual(before)
    expect(w.routes[0]!.hosts).toContain("shop.test")
    expect(w.running()).toEqual(["live-1-web"])
  })
  test("what is taken back from a place counts at once, also when the rest does not work", async () => {
    const w = await started()
    await settings(w, place => ({ ...place, alone: { back: { minutes: 30, by: PERSON, at: w.now() }, live: null } }))
    w.fail("1-2")
    expect((await settings(w, place => ({ ...place, settings: { MODE: "x" }, alone: { back: null, live: null } }))).state).toBe("undone")
    expect(w.book.place(PLACE)!.place).toMatchObject({ settings: {}, alone: { back: null } })
  })
  test("start it anew only when something of it is different", async () => {
    const own = releaseOf("4", { live: { settings: { THEME: "light" }, secrets: ["PAY"] } }), w = await started({}, placeOf(), [own]), live = () => w.book.live(PLACE)!
    await w.carry(w.liveOrder(own, "live-4"), null, new Map([["PAY", "one"]]))
    const runs = () => w.book.runs(PLACE).length, had = runs()
    await settings(w, place => ({ ...place, keep: { ...place.keep, logDays: 3 } }), new Map([["PAY", "one"]]))
    expect(runs()).toBe(had)
    await settings(w, place => place, new Map([["PAY", "two"]]))
    expect([runs(), w.sealed.get(`${PLACE}-${live().id}`)!.get("PAY")]).toEqual([had + 1, "two"])
    await settings(w, place => ({ ...place, settings: { THEME: "dark", EXTRA: "1" } }), new Map([["PAY", "two"]]))
    expect(live().setup.settings).toEqual({ THEME: "dark", EXTRA: "1" })
    // What is taken out is gone, and what came with the version is back.
    await settings(w, place => ({ ...place, settings: {} }), new Map([["PAY", "two"]]))
    expect(live().setup.settings).toEqual({ THEME: "light" })
  })
  test("do not become the version before", async () => {
    const w = await started(), state = () => w.watch().state(w.book.place(PLACE)!)
    await w.carry(w.liveOrder(releaseOf("2"), "live-2"))
    for (const MODE of ["a", "b", "c", "d"]) await settings(w, place => ({ ...place, settings: { MODE } }))
    expect(state()).toMatchObject({ release: "2", before: { release: "1", data: "kept" }, settingsBefore: { settings: { MODE: "c" } } })
    // Of four sets of settings, none takes the place of a version that should be kept.
    expect(w.book.runs(PLACE).filter(run => run.state === "kept").map(run => run.release)).toEqual(["1"])
    expect((await w.carry({ do: "back", id: "back", place: PLACE, from: "2", to: "1", data: null, by: PERSON, why: "" })).state).toBe("done")
    expect(w.running()).toEqual(["live-1-web"])
  })
})

describe("trials", () => {
  const there = (w: World) => w.book.places().map(row => row.id).sort()
  test("a project has one, and it ends when its version is live", async () => {
    const w = await started()
    await w.carry(trial("2"))
    await w.carry(trial("3"))
    expect(there(w)).toEqual([PLACE, "acme.shop.try-3"])
    await w.carry(w.liveOrder(releaseOf("3"), "live-3"))
    expect(there(w)).toEqual([PLACE])
    expect(w.running()).toEqual(["live-3-web"])
  })
  test("never stays much longer than the offer that it belongs to", async () => {
    const w = await started()
    await w.carry(trial("2"))
    expect(w.book.place("acme.shop.try-2")!.until! - w.now()).toBeLessThanOrEqual(9 * DAY)
  })
  test("gives way when the memory is needed for customers, the one that nobody opened for the longest time first", async () => {
    const w = await started()
    for (const project of ["blog", "forum"]) { const order = trial("2", project) as Extract<Order, { do: "trial" }>; w.add(order.release); await w.carry(order); w.pass(HOUR) }
    w.book.saveCounted({ place: "acme.blog.try-2", release: "2", at: w.now(), asked: 3, refused: 0, failed: 0, page: 0, p50: 1, p95: 1, checks: { ok: 1, failed: 0 }, restarts: 0, memoryMb: 1, diskMb: 1 })
    // Enough for the shop two times and one trial.
    w.knobs.machine = { memoryMb: 512 + 3 * 128 + 10, freeMemoryMb: 400, freeDiskMb: 50_000 }
    const beside = releaseOf("2", { live: { over: "beside", change: null } })
    w.add(beside)
    w.beside(true)
    expect((await w.carry(w.liveOrder(beside, "live-2"))).state).toBe("done")
    expect(there(w)).toEqual(["acme.blog.try-2", PLACE])
  })
  test("and one trial does not push out another one", async () => {
    const w = await started(), other = trial("2", "blog") as Extract<Order, { do: "trial" }>
    w.add(other.release)
    await w.carry(trial("2"))
    w.knobs.machine = { memoryMb: 512 + 2 * 128, freeMemoryMb: 400, freeDiskMb: 50_000 }
    const report = await w.carry(other), { says } = report
    // That says nothing about the version, so it can be tried again.
    expect(report).toMatchObject({ state: "undone", again: true, says: expect.stringContaining("There is not enough memory on this server") })
    expect(says).toContain("This was a trial, so your live product was not touched.")
    expect(there(w)).toContain("acme.shop.try-2")
  })
})

describe("the disk", () => {
  const breaking = (id: string) => releaseOf(id, { data: { kind: "breaks", says: ["x"], loses: [] } })
  test("is looked at before anybody waits", async () => {
    const w = await started()
    w.knobs.rooms = [{ store: "shop", usedMb: 4_000, freeMb: 9_000, sizeMb: 13_000 }]
    w.knobs.machine = { ...w.knobs.machine, freeDiskMb: 4_500 }
    w.history.length = 0
    const report = await w.carry(w.liveOrder(releaseOf("2"), "live-2"))
    expect(report).toMatchObject({ state: "undone", again: true, says: expect.stringContaining("The copy of the data needs 4,000 MB, and only 3,476 MB are free for it") })
    expect(w.history.flat().some(route => route.hold)).toBe(false)
    expect(await w.carry({ do: "copy", id: "copy-1", place: PLACE, why: "by_hand" })).toMatchObject({ state: "undone", again: true })
    expect(await w.carry({ do: "remove", id: "remove-1", place: PLACE, by: PERSON })).toMatchObject({ state: "failed", again: true })
    expect(w.running()).toEqual(["live-1-web"])
  })
  test("does not fill up with copies from before each change", async () => {
    const w = await started({}, placeOf({ keep: { logDays: 14, copies: { daily: 0, weekly: 0 }, releases: 2 } }), ["4", "5", "6", "7", "8"].map(breaking))
    for (const id of ["4", "5", "6", "7", "8"]) expect((await w.carry(w.liveOrder(breaking(id), `live-${id}`))).state).toBe("done")
    expect(w.book.copies(PLACE).length).toBe(3)
    expect(w.copies.size).toBe(3)
    // The one that going back needs is there.
    expect(w.watch().state(w.book.place(PLACE)!).before).toMatchObject({ release: "7", data: "lost_since_copy" })
    // Unless it is damaged by now: then nobody is told that going back is possible.
    const { copy } = w.watch().state(w.book.place(PLACE)!).before!
    w.knobs.rotten.add(copy!)
    await w.carry({ do: "check", id: "check-1", place: PLACE, copy: copy! })
    expect(w.watch().state(w.book.place(PLACE)!).before).toMatchObject({ release: "7", data: "not_possible", copy: null })
  })
  test("keeps nothing of an attempt that was taken back", async () => {
    const w = await started({ "2": { starts: false } })
    for (const id of ["a", "b", "c"]) { w.pass(5); expect((await w.carry(w.liveOrder(releaseOf("2"), `live-2${id}`))).state).toBe("undone") }
    expect(w.copies.size).toBe(0)
  })
  test("a copy that is damaged by now is told, and nothing goes back to it", async () => {
    const w = await started()
    await w.carry({ do: "copy", id: "copy-1", place: PLACE, why: "by_hand" })
    expect(await w.carry({ do: "check", id: "check-1", place: PLACE, copy: "copy-1" })).toMatchObject({ state: "done", says: "The copy is good.", found: { copy: { id: "copy-1", checked: { ok: true } } } })
    w.knobs.rotten.add("copy-1")
    const told = await w.carry({ do: "check", id: "check-2", place: PLACE, copy: "copy-1" })
    expect([told.state, told.says]).toEqual(["undone", expect.stringContaining("The copy is not what it was when it was made.")])
    expect(w.book.copies(PLACE)[0]!.checked!.ok).toBe(false)
    expect((await w.carry({ do: "restore", id: "restore-1", place: PLACE, copy: "copy-1", by: PERSON })).says).toContain("That copy is damaged, so it cannot go back.")
    expect((await w.carry({ do: "check", id: "check-3", place: PLACE, copy: "nothing" })).says).toContain("That copy is not there any more.")
    // Visitors noticed none of it.
    expect(w.history.at(-1)!.every(route => route.to !== null)).toBe(true)
  })
  test("a person can throw a copy away, also of a place that is closed", async () => {
    const w = await started()
    await w.carry({ do: "copy", id: "copy-1", place: PLACE, why: "by_hand" })
    expect((await w.carry({ do: "drop", id: "drop-1", place: PLACE, copy: "copy-1", by: PERSON })).state).toBe("done")
    await w.carry({ do: "remove", id: "remove-1", place: PLACE, by: PERSON })
    expect(w.book.copies(PLACE).map(copy => copy.why)).toEqual(["before_remove"])
    expect((await w.carry({ do: "drop", id: "drop-2", place: PLACE, copy: "remove-1-last", by: PERSON })).state).toBe("done")
    expect([w.copies.size, w.book.copies(PLACE)]).toEqual([0, []])
  })
})

test("closing a place leaves nothing of what it said", async () => {
  const w = await started()
  await w.carry(w.liveOrder(releaseOf("2"), "live-2"))
  w.logs.set(PLACE, ["Mrs Smith ordered"])
  await w.carry({ do: "remove", id: "remove-1", place: PLACE, by: PERSON })
  expect(w.logs.size).toBe(0)
})
test("the keeper ended while it closed a place: what it said goes in the next round", async () => {
  const w = await started()
  w.logs.set("acme.gone.live", ["Mrs Smith ordered"])
  w.logs.set(PLACE, ["fine"])
  await w.watch().tick()
  expect([...w.logs.keys()]).toEqual([PLACE])
})
test("a rehearsal does not send anybody to a log that is not kept", async () => {
  const w = await started({ "2": { change: () => { throw new Error("no") } } }), report = await w.carry({ do: "rehearse", id: "r", place: PLACE, release: releaseOf("2") })
  expect(report.found).toMatchObject({ data: { kind: "unknown", says: [expect.stringContaining("What it said there is not kept")] } })
  expect(w.logs.has(`${PLACE}.try`)).toBe(false)
  expect(w.logs.has(PLACE)).toBe(true)
})

test("the program of a database is fetched before anybody waits, and without it nothing changes", async () => {
  const image = `postgres@sha256:${"a".repeat(64)}`, made = releaseOf("2"), two: Release = { ...made, how: { ...made.how, data: [{ kind: "postgres", name: "shop", image, setting: "DATABASE_URL" }] } }
  const w = await started()
  w.add(two)
  w.knobs.unfetched = true
  const report = await w.carry(w.liveOrder(two, "live-2"))
  expect(report).toMatchObject({ state: "undone", says: expect.stringContaining("could not be fetched") })
  expect([w.fetched, w.running(), w.history.flat().some(route => route.hold)]).toEqual([[image], ["live-1-web"], false])
})
