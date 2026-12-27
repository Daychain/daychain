// When something is wrong, when Daychain goes back by itself, and what the factory hears of it.

import { describe, expect, test } from "bun:test"
import type { Asked, Counted, Fault, LivePlace } from "../contract"
import { callsPerson, grave, mayGoBack, normalOf, type Seen, signsOf, worse } from "../src/keeper/normal"
import { pathShape, signalOf } from "../src/signals"
import { openWorld, PERSON, PLACE, placeOf, releaseOf } from "./world"

const NOW = 1_800_000_000_000, DAY = 86_400_000
const counted = (at: number, more: Partial<Counted> = {}): Counted => ({ place: "a.b.c", release: "2", at, asked: 100, refused: 0, failed: 0, page: 0, p50: 20, p95: 80, checks: { ok: 30, failed: 0 }, restarts: 0, memoryMb: 50, diskMb: 1, ...more })
const calm: Seen = { failedChecks: 0, crashes: [], memory: [], disk: [], freeMb: null, ended: false }
const kinds = (some: Counted[], seen: Partial<Seen> = {}, normal: Parameters<typeof signsOf>[2] = null) => signsOf(some, { ...calm, ...seen }, normal, NOW).map(sign => sign.kind)

test("one failed request in a quiet shop is not an outage, and many are", () => {
  expect(kinds([counted(NOW - 1000, { asked: 3, failed: 1 })])).toEqual([])
  expect(kinds([counted(NOW - 1000, { asked: 200, failed: 9 })])).toEqual([])
  expect(kinds([counted(NOW - 1000, { asked: 100, failed: 6 })])).toEqual(["errors"])
  // Where a tenth always fails, that alone says nothing about the new version.
  expect(kinds([counted(NOW - 1000, { asked: 100, failed: 20 })], {}, { asked: 100, failedPart: 0.1, refusedPart: 0, p95: 80, from: 0, until: NOW })).toEqual([])
})
test("down after three looks, slow after ten minutes, crashes after three, memory at once", () => {
  expect([kinds([], { failedChecks: 2 }), kinds([], { failedChecks: 3 }), kinds([], { ended: true })]).toEqual([[], ["down"], ["down"]])
  const slow = (minutes: number) => counted(NOW - minutes * 60_000, { p95: 3000 })
  expect([kinds([slow(1)]), kinds([slow(1), slow(6)])]).toEqual([[], ["slow"]])
  expect([kinds([], { crashes: [1, 2] }), kinds([], { crashes: [1, 2, 3] }), kinds([], { memory: [1] })]).toEqual([[], ["crash"], ["memory"]])
  expect([kinds([], { disk: [{ store: "s", part: 0.8, days: null }] }), kinds([], { disk: [{ store: "s", part: 0.86, days: null }] }), kinds([], { disk: [{ store: "s", part: 0.2, days: 3 }] })]).toEqual([[], ["disk"], ["disk"]])
})
test("what is usual needs three days", () => {
  expect(normalOf([counted(NOW - DAY)], NOW)).toBeNull()
  expect(normalOf([counted(NOW - 4 * DAY, { failed: 10 }), counted(NOW - DAY)], NOW)).toMatchObject({ asked: 100, failedPart: 0.05, p95: 80 })
})
test("a full disk calls a person, and going back would not help", () => {
  const seen: Seen = { ...calm, disk: [{ store: "s", part: 0.96, days: null }] }, [sign] = signsOf([], seen, null, NOW)
  expect([callsPerson(sign!, seen), grave(sign!, seen)]).toEqual([true, false])
})

describe("going back without a person", () => {
  const all: Parameters<typeof mayGoBack>[0] = { alone: { minutes: 30, by: "person:ada", at: 1 }, since: NOW - 60_000, now: NOW, before: { release: "1", data: "kept" }, worse: true, settingsChanged: false, wentBackBefore: false }
  test("when everything speaks for it", () => expect(mayGoBack(all)).toEqual({ ok: true, to: "1" }))
  test.each([
    ["not_allowed", { alone: null }], ["already_went_back", { wentBackBefore: true }], ["too_late", { since: NOW - 31 * 60_000 }], ["too_late", { alone: { minutes: 1e9, by: "person:ada", at: 1 }, since: NOW - 25 * 3_600_000 }],
    ["nothing_before", { before: null }], ["loses_data", { before: { release: "1", data: "lost_since_copy" } }], ["was_like_that_before", { worse: false }], ["settings_changed", { settingsChanged: true }],
  ] as [string, Partial<typeof all>][])("not when %s", (why, change) => expect(mayGoBack({ ...all, ...change })).toEqual({ ok: false, why } as never))
})

describe("was it as bad before", () => {
  const share = (at: number, failed: number, release = "2") => counted(at, { asked: 100, failed, release })
  test.each([
    ["nobody came before", 10, [], [], true], ["none failed before", 10, [share(NOW - 60 * 60_000, 0, "1")], [], true], ["half as many failed before", 20, [share(NOW - 60 * 60_000, 10, "1")], [], true],
    ["almost as many failed before", 19, [share(NOW - 60 * 60_000, 10, "1")], [], false], ["more failed before", 10, [share(NOW - 60 * 60_000, 30, "1")], [], false],
  ] as [string, number, Counted[], [], boolean][])("%s", (_, failed, before, then, expected) => expect(worse(["errors"], [share(NOW - 1000, failed)], before, then, NOW)).toBe(expected))
  test("for the other signs it counts whether the version before had the same one", () => {
    expect(worse(["memory"], [], [], ["memory"], NOW)).toBe(false)
    expect(worse(["memory", "down"], [], [], ["memory"], NOW)).toBe(true)
  })
})
test("a jump of refused requests is a sign, and a usual amount is not", () => {
  expect(kinds([counted(NOW - 1000, { asked: 230, refused: 114 })])).toEqual(["refused"])
  expect(kinds([counted(NOW - 1000, { asked: 230, refused: 30 })])).toEqual([])
  expect(kinds([counted(NOW - 1000, { asked: 12, refused: 9 })])).toEqual([])
  // Where a third is always refused, a third says nothing.
  expect(signsOf([counted(NOW - 1000, { asked: 100, refused: 40 })], calm, null, NOW, [counted(NOW - 3_600_000, { asked: 100, refused: 33, release: "1" })])).toEqual([])
  expect(grave({ kind: "refused", facts: [] }, calm)).toBe(false)
})
test("everything that runs full is one sign, and the disk of the server is part of it", () => {
  const signs = signsOf([], { ...calm, freeMb: 900, disk: [{ store: "shop", part: 0.9, days: 2 }, { store: "pictures", part: 0.88, days: null }] }, null, NOW)
  expect(signs).toEqual([{ kind: "disk", facts: ['The room for "shop" is 90 percent full.', "At this pace it is full in 2 days.", 'The room for "pictures" is 88 percent full.', "The disk of this server has only 900 MB left. Nothing new goes live until there is more."] }])
  expect([callsPerson(signs[0]!, { ...calm, freeMb: 900 }), callsPerson(signs[0]!, { ...calm, freeMb: 2_900 }), kinds([], { freeMb: 2_900 }), kinds([], { freeMb: 3_100 })]).toEqual([true, false, ["disk"], []])
})

test("the same fault is one signal, and an address loses what a customer put into it", () => {
  const fault: Fault = { kind: "errors", place: "a.b.c", release: "2", key: "k1", since: NOW, until: null, facts: ["7 of 90 requests failed within five minutes."], where: [], path: "/orders/*", did: "went_back" }
  const [one, two] = [signalOf(fault), signalOf({ ...fault, key: "k2", since: NOW + 5 })]
  expect(one.fault).toEqual(two.fault)
  expect(one).toMatchObject({ source: "probe", title: "Requests to the product fail (version 2)" })
  expect(one.body).toContain("The version before is live again.")
  expect(pathShape("/orders/mrs-smith/12?token=abc", new Set(["orders"]))).toBe("/orders/*/*")
})

describe("with the clock running", () => {
  const HOUR = 3_600_000
  async function open(more: Parameters<typeof placeOf>[0], acts: Parameters<typeof openWorld>[0] = { "2": { form: 7 } }) { const w = openWorld(acts), one = releaseOf("1"); w.add(one, releaseOf("2")); await w.open(placeOf(more)); await w.carry(w.liveOrder(one, "live-1")); return w }
  test.each([["", false], [", also on a busy server", true]])("seven daily and four weekly copies stay, however long it runs%s", async (_, busy) => {
    const w = await open({ keep: { logDays: 14, copies: { daily: 7, weekly: 4 }, releases: 2 } }), watch = w.watch(), sizes: number[] = []
    if (busy) w.slowClock()
    for (let day = 0; day < 60; day++) { for (let part = 0; part < 4; part++) { await watch.tick(); await w.carrier.idle(); w.pass(6 * HOUR) } sizes.push(w.book.copies(PLACE).length) }
    const ages = w.book.copies(PLACE).map(copy => Math.round((w.now() - copy.at) / (24 * HOUR)))
    // One a day for a week, then one a week. Nothing in between, and never none.
    expect(ages.filter(age => age <= 7).length).toBeGreaterThanOrEqual(6)
    expect(ages.filter(age => age > 8).length).toBeGreaterThanOrEqual(3)
    expect(Math.max(...ages)).toBeLessThanOrEqual(30)
    expect(Math.max(...sizes)).toBeLessThanOrEqual(13)
    expect(w.copies.size).toBe(w.book.copies(PLACE).length)
  })
  test("a product that does not answer is down after three looks, and a trial ends by itself", async () => {
    const w = await open({}), watch = w.watch()
    w.powerOff()
    w.boxes.get(`dc-live-${PLACE}-1-web`)!.spec.image = "x:none"
    for (const _ of [1, 2, 3]) await watch.tick()
    expect(watch.state(w.book.place(PLACE)!).does).toBe("well")
    w.boxes.clear()
    for (const _ of [1, 2, 3]) await watch.tick()
    expect(watch.state(w.book.place(PLACE)!)).toMatchObject({ does: "down", faults: [{ kind: "down", did: "called_a_person" }] })
    const release = releaseOf("2")
    await w.carry({ do: "trial", id: "t", place: "acme.shop.try-2", release, settings: {}, until: w.now() + HOUR, word: null })
    expect(w.book.place("acme.shop.try-2")).not.toBeNull()
    w.pass(2 * HOUR)
    await watch.tick()
    await w.carrier.idle()
    expect(w.book.place("acme.shop.try-2")).toBeNull()
  })

  describe("copies", () => {
    const daily = { keep: { logDays: 14, copies: { daily: 7, weekly: 4 }, releases: 2 } }
    type W = Awaited<ReturnType<typeof open>>
    /** So many hours, one round every quarter of an hour. */
    const hours = async (w: W, watch: ReturnType<W["watch"]>, many: number) => { for (let i = 0; i < many * 4; i++) { w.pass(HOUR / 4); await watch.tick(); await w.carrier.idle() } }
    const state = (w: W, watch: ReturnType<W["watch"]>) => watch.state(w.book.place(PLACE)!)
    test("one that did not work is tried every hour, somebody is called after two days, and a good one ends it", async () => {
      const w = await open(daily), watch = w.watch(), tried = () => (w.book.db.query("SELECT count(*) AS n FROM ord WHERE id LIKE 'daily-%'").get() as { n: number }).n
      expect(state(w, watch).says).toContain("There is no copy of its data yet.")
      w.knobs.damaged = true
      await hours(w, watch, 29)
      expect(tried()).toBeGreaterThanOrEqual(5)
      expect(tried()).toBeLessThanOrEqual(7)
      expect(state(w, watch)).toMatchObject({ does: "badly", faults: [{ kind: "copy_failed", did: "nothing" }] })
      await hours(w, watch, 21)
      expect(state(w, watch).faults).toMatchObject([{ kind: "copy_failed", did: "called_a_person", facts: [expect.stringContaining("There is no good copy of the data yet."), expect.stringContaining("the disk is full")] }])
      w.knobs.damaged = false
      await hours(w, watch, 2)
      const now = state(w, watch)
      expect(now).toMatchObject({ does: "well", faults: [], copied: expect.any(Number) })
      expect(now.says).toMatch(/The last copy of its data is .* old, and it is on this server only\./)
      // Once when it began, once when it became serious, once when it was over.
      expect(w.book.events(0, "acme").filter(event => event.type === "fault").length).toBe(3)
    })
    test("a product that changes every day gets its daily copy all the same", async () => {
      const w = await open(daily), watch = w.watch()
      for (let day = 1; day <= 4; day++) { await hours(w, watch, 20); const next = releaseOf(`1${day}`, { live: { change: null } }); w.add(next); expect((await w.carry(w.liveOrder(next, `live-1${day}`))).state).toBe("done") }
      expect(w.book.copies(PLACE).filter(copy => copy.why === "daily").length).toBeGreaterThanOrEqual(2)
    })
    test("a new version with a change of the data waits for no daily copy: it makes its own, or it does not go live", async () => {
      const w = await open(daily)
      w.knobs.damaged = true
      expect(await w.carry(w.liveOrder(releaseOf("2"), "live-2"))).toMatchObject({ state: "undone", says: expect.stringContaining("The data could not be copied") })
      expect(w.running()).toEqual(["live-1-web"])
    })
  })

  describe("going back by itself", () => {
    const allowed = (minutes = 30) => ({ alone: { back: { minutes, by: PERSON, at: Date.now() }, live: null } })
    type W = Awaited<ReturnType<typeof open>>
    let id = 0
    /** So many requests, of which some fail or are refused. */
    const visits = (w: W, all: number, failed: number, refused = 0) => w.knobs.asked.push(...Array.from({ length: all }, (_, i): Asked => ({ id: ++id, at: w.now(), place: PLACE, status: i < failed ? 500 : i < failed + refused ? 422 : 200, ms: 10 })))
    async function second(more: Partial<LivePlace>, before: (w: W) => Promise<void> | void = () => {}) {
      const w = await open(more, {}), two = releaseOf("2", { live: { change: null } })
      w.add(two)
      await before(w)
      expect((await w.carry(w.liveOrder(two, "live-2"))).state).toBe("done")
      w.pass(1_000)
      return w
    }
    const round = async (w: W, watch = w.watch()) => { w.pass(1_000); await watch.tick(); await w.carrier.idle(); return watch.state(w.book.place(PLACE)!) }
    test("when a fifth of the requests fails, and did not before", async () => {
      const w = await second(allowed(), async w => { visits(w, 100, 1); await round(w) })
      visits(w, 100, 20)
      expect(await round(w)).toMatchObject({ release: "1" })
      expect(w.book.events(0, "acme").find(event => event.type === "back")).toMatchObject({ from: "2", to: "1", by: "alone", why: expect.stringContaining("20 of 100 requests failed within five minutes.") })
    })
    test("not when it was as bad before: then somebody is called, with the reason", async () => {
      const w = await second(allowed(), async w => { visits(w, 100, 15); await round(w) })
      visits(w, 100, 20)
      expect(await round(w)).toMatchObject({ release: "2", faults: [{ kind: "errors", did: "called_a_person", facts: [expect.any(String), "It does not go back by itself, because the version before was about as bad."] }] })
    })
    test("visitors who read the page while it changed over are no failed requests of anybody", async () => {
      const w = await second(allowed(), async w => { visits(w, 50, 0); w.knobs.asked.push(...Array.from({ length: 50 }, (): Asked => ({ id: ++id, at: w.now(), place: PLACE, status: 0, ms: 10_000 }))); await round(w) })
      expect(w.book.counted(PLACE, 0).find(one => one.release === "1")).toMatchObject({ asked: 50, failed: 0, page: 50, p95: 10 })
      visits(w, 100, 20)
      expect((await round(w)).release).toBe("1")
    })
    test("where nobody allowed it, somebody is called in the first half hour", async () => {
      const w = await second({})
      visits(w, 100, 20)
      expect((await round(w)).faults).toMatchObject([{ kind: "errors", did: "called_a_person", facts: [expect.any(String), "It does not go back by itself, because nobody allowed that here."] }])
      // Later the same is work for the factory, and no reason to wake somebody.
      const later = await second({})
      later.pass(2 * HOUR)
      visits(later, 100, 20)
      expect((await round(later)).faults).toMatchObject([{ kind: "errors", did: "nothing" }])
    })
    test("many refused requests call somebody and are said, and it stays as it is", async () => {
      const w = await second(allowed())
      visits(w, 230, 0, 114)
      const state = await round(w)
      expect(state).toMatchObject({ release: "2", does: "badly", faults: [{ kind: "refused", did: "called_a_person" }] })
      expect(state.says).toContain("114 of 230 requests were refused by the product within five minutes.")
    })
    test("not after somebody changed the settings: they may be the reason", async () => {
      const w = await second(allowed())
      await w.carry({ do: "settings", id: "set", place: PLACE, to: { ...w.book.place(PLACE)!.place, settings: { MODE: "x" } }, by: PERSON })
      visits(w, 100, 20)
      const state = await round(w)
      expect(state).toMatchObject({ release: "2", settingsBefore: { settings: {} }, faults: [{ did: "called_a_person", facts: [expect.any(String), expect.stringContaining("its settings were changed")] }] })
    })
    test("when it does not work, somebody is called and reads why", async () => {
      const w = await second(allowed()), watch = w.watch()
      w.fail("1")
      visits(w, 100, 20)
      const state = await round(w, watch), order = state.order!
      expect(order).toMatchObject({ state: "undone", needs: expect.stringContaining("Somebody has to look at it now.") })
      visits(w, 100, 20)
      expect((await round(w, watch)).faults).toMatchObject([{ did: "called_a_person", facts: [expect.any(String), expect.stringContaining("Going back to the version before did not work.")] }])
      expect(w.running()).toEqual(["live-2-web"])
    })
  })
  test("only one product of a factory says that the disk of the server is full", async () => {
    const w = await open({}), other = { ...releaseOf("1"), project: "blog", image: "dc-live/acme.blog:1" }, blog = { ...placeOf(), id: "acme.blog.live", project: "blog", addresses: [] }
    w.add(other)
    await w.carry({ do: "settings", id: "place-blog", place: blog.id, to: blog, by: PERSON })
    w.book.saveRun({ ...w.book.live(PLACE)!, place: blog.id, order: "made-up" })
    w.knobs.machine = { ...w.knobs.machine, freeDiskMb: 800 }
    const watch = w.watch()
    w.pass(1_000)
    await watch.tick()
    expect(w.book.places().map(row => watch.state(row).faults.filter(fault => fault.kind === "disk").map(fault => fault.did))).toEqual([["called_a_person"], []])
  })
})
