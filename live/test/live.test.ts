// The part that the engine is handed: one yes is one order, and nothing is done on an old picture.

import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Order, OrderReport, PlaceEvent, PlaceState, Target, TargetRef } from "../contract"
import { createLive, openShelf } from "../src/index"
import { PERSON, PLACE, placeOf, releaseOf } from "./world"

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })
const ref: TargetRef = { kind: "command", command: ["x"], image: "x", secrets: [], hosts: [] }

function open() {
  const home = mkdtempSync(join(tmpdir(), "dc-live-")), orders: { order: Order; secrets: string[] }[] = [], place = placeOf({ target: ref, first: 1 }), events: PlaceEvent[] = [], handed: string[] = []
  folders.push(home)
  const reports = new Map<string, OrderReport>(), one = releaseOf("1").content
  let now: number | null = null, version = 1, state: PlaceState = { place: PLACE, release: "1", since: 1, does: "well", says: "", looked: 1, with: { content: one, name: "One", hosts: [], secrets: ["PAY"], settings: {}, limits: place.limits, over: "held", startMs: 900 }, left: [], before: { release: "0", data: "lost_since_copy", copy: "c1", wait: 4 }, settingsBefore: null, copied: null, faults: [], addresses: [], now: null, normal: null, order: null }
  const target: Target = {
    ref, look: async () => ({ at: 1, ok: true, lines: [], system: null, ports: [], can: {} as never }), bring: async () => {},
    async order(order, given) { orders.push({ order, secrets: [...given.secrets.keys()] }); const report: OrderReport = { id: order.id, place: order.place, state: "running", steps: [], says: "", needs: null, again: false, found: null }; reports.set(order.id, report); return report },
    report: async id => reports.get(id) ?? null, state: async () => state, async *events(after) { yield* events.filter(event => event.id > after) }, logs: async () => [], close: async () => {},
  }
  const release = releaseOf("2", { live: { secrets: ["PAY"] } })
  openShelf(home).put(release)
  const make = () => createLive({ now: () => now ?? Date.now(), factory: "acme", home, places: () => [place], workshop: {} as never, line: () => () => Promise.reject(new Error("no server here")), target: () => target, vault: { versions: async () => new Map([["PAY", version]]), hand: async (project, name, names) => { handed.push(`${project}/${name}/${names.join()}`); return { secrets: new Map(names.map(one => [one, "a value"])) } } } })
  return { make, home, clock(at: number) { now = at }, place, release, orders, events, handed, get state() { return state }, change(more: Partial<PlaceState>) { state = { ...state, ...more } }, newValue() { version++ } }
}
const offered = async (w: ReturnType<typeof open>) => { const { offer, seen } = await w.make().offer(w.release, w.place, w.state, ["Something new."]); return { offer, yes: { offer: offer.id, seen, by: PERSON, at: Date.now() } } }

test("whoever got no answer asks again, and nothing happens twice", async () => {
  const w = open(), { offer, yes } = await offered(w), first = await w.make().goLive(offer, yes)
  // It is live by now, so the offer would not fit any more. It is the same yes, and it was carried out.
  w.change({ release: "2" })
  expect(await w.make().goLive(offer, yes)).toEqual(first)
  expect(w.orders.length).toBe(1)
  expect(w.orders[0]!.secrets).toEqual(["PAY"])
  expect(w.handed).toEqual(["shop/live/PAY"])
  expect(JSON.stringify(w.orders[0]!.order)).not.toContain("a value")
  // A new yes for the same words is a new order, for example after it was taken back once.
  w.change({ release: "1" })
  await w.make().goLive(offer, { ...yes, at: yes.at + 1 })
  expect(new Set(w.orders.map(one => one.order.id)).size).toBe(2)
})
test("what changed since the question stops it", async () => {
  const w = open(), { offer, yes } = await offered(w)
  expect(w.make().goLive({ ...offer, card: { ...offer.card, risks: [] , mind: [] } , wait: 0 }, yes)).rejects.toThrow("What was agreed to is not what is here now")
  w.newValue()
  expect(w.make().goLive(offer, yes)).rejects.toThrow("Something is different by now")
  const again = await offered(w)
  w.change({ with: { ...w.state.with!, content: `sha256:${"b".repeat(64)}` } })
  expect(w.make().goLive(again.offer, again.yes)).rejects.toThrow("Something is different by now")
  await Bun.sleep(5)
  expect(w.orders.length).toBe(0)
})
test("only a release that is ready is offered", async () => { const w = open(); expect(w.make().offer({ ...w.release, state: "not_ready", why: "Paying does not work." }, w.place, w.state, [])).rejects.toThrow("Paying does not work.") })
test("going back with loss has to be said, and is done once", async () => {
  const w = open(), back = (id: string, data: boolean) => w.make().goBack({ id, place: PLACE, data, by: PERSON, why: "" })
  expect(back("b1", false)).rejects.toThrow("The owner has to say that")
  await back("b2", true)
  w.change({ release: "0", before: null })
  await back("b2", true)
  expect(w.orders.map(one => one.order)).toMatchObject([{ do: "back", from: "1", to: "0", data: { copy: "c1" } }])
  expect(back("b3", true)).rejects.toThrow("There is no version to go back to.")
})
test("only a person goes back or changes a place", async () => {
  const w = open(), live = w.make()
  expect(live.goBack({ id: "b1", place: PLACE, data: true, by: "agent:builder" as never, why: "" })).rejects.toThrow("Only a person can go back")
  for (const order of [{ do: "stop", id: "s", place: PLACE, by: "agent:builder" }, { do: "settings", id: "t", place: PLACE, to: w.place, by: "alone" }, { do: "drop", id: "u", place: PLACE, copy: "c1", by: "" }]) expect(live.order(order as never)).rejects.toThrow("Only a person")
  await Bun.sleep(5)
  expect(w.orders).toEqual([])
})
test("an offer that was made yesterday can still be agreed to, and one from last week cannot", async () => {
  const w = open(), day = 86_400_000, start = Date.now()
  w.clock(start)
  const { offer, seen } = await w.make().offer(w.release, w.place, w.state, ["Something new."])
  w.clock(start + day)
  expect((await w.make().goLive(offer, { offer: offer.id, seen, by: PERSON, at: start + day })).state).toBe("running")
  w.clock(start + 9 * day)
  expect(w.make().goLive(offer, { offer: offer.id, seen, by: PERSON, at: start + 9 * day })).rejects.toThrow("older than 7 days")
})
test("the card names versions that were made since and never went live", async () => {
  const w = open(), shelf = openShelf(w.home)
  shelf.put({ ...releaseOf("0"), built: 1 })
  shelf.put({ ...releaseOf("1"), built: 10 })
  shelf.put({ ...releaseOf("1b"), built: 20, state: "not_ready", why: "Paying does not work." })
  shelf.put({ ...releaseOf("9"), built: 99, state: "not_ready", why: "Later." })
  const { offer } = await w.make().offer({ ...w.release, built: 30 }, w.place, w.state, [])
  expect(offer.card.says).toEqual(["Version 2 takes the place of version 1 at shop.test.", "Version 1b was made before it and never went live. It did not pass: Paying does not work."])
})
test("releases, copies and log lines can be read from outside", async () => {
  const w = open(), shelf = openShelf(w.home), live = w.make()
  shelf.put({ ...releaseOf("1"), built: 10 })
  shelf.put({ ...releaseOf("3"), built: 99 })
  expect(live.releases("shop").map(one => one.id)).toEqual(["3", ...(w.release.built > 10 ? ["2", "1"] : ["1", "2"])])
  expect(await live.copies(PLACE)).toEqual([])
  expect(await live.logs(PLACE, { from: null, until: null, words: "", most: 10 })).toEqual([])
  expect(live.logs("acme.other.live", { from: null, until: null, words: "", most: 10 })).rejects.toThrow("There is no such place.")
})
test("what was set aside is read from a server, and nowhere else", async () => {
  const w = open()
  expect(w.make().setAside(PLACE, "c1")).rejects.toThrow("nothing is set aside")
})

test("the news go on where they stopped, and what was not finished comes again", async () => {
  const w = open(), listen = async (most: number) => { const stop = new AbortController(), got: number[] = []; for await (const event of w.make().follow(stop.signal)) { got.push(event.id); if (got.length === most) break } stop.abort(); return got }
  for (const id of [1, 2, 3]) w.events.push({ id, at: id, place: PLACE, type: "live", release: "1", by: PERSON })
  // The second one was given out, but whoever worked on it was stopped.
  expect(await listen(2)).toEqual([1, 2])
  expect(await listen(2)).toEqual([2, 3])
})
