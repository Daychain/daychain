// What the owner met when he used the list with a repository that has hundreds of issues. He does not write programs, and he is asked only what a person decides.

import { afterEach, expect, test } from "bun:test"
import { finish, READ_EVERY_MS, world } from "./github-world"
import { check, issue, numberOf, rows, setup, wrote } from "./helpers"
import { ANNA, DAY, START } from "./stand-in"

const HOUR = DAY / 24
afterEach(finish)
const titles = (all: { title: string }[]): string[] => all.map(({ title }) => title)

test("of three hundred issues the newest come in first, and it is said how many there is no room for", async () => {
  const w = world()
  // The oldest is ten years old. One came in every twelve days.
  for (let i = 0; i < 302; i++) { const made = w.hub.issue({ title: `Issue ${i}` }); made.created = made.updated = START - (302 - i) * 12 * DAY }
  await w.connect(); await w.on("reads")
  await w.later()
  const got = new Set(titles(w.all()))
  expect(got.size).toBeGreaterThanOrEqual(100)
  for (let i = 301; i > 301 - got.size; i--) expect([i, got.has(`Issue ${i}`)]).toEqual([i, true])
  await w.later(DAY, 4)
  expect(w.all()).toHaveLength(302)
  expect(w.loop.list({ project: "shop" }).notes.join(" ")).toContain("wait until somebody marks them as understood")
})

test("whoever wants only the last months gets only these", async () => {
  const w = world()
  for (let i = 0; i < 40; i++) { const made = w.hub.issue({ title: `Issue ${i}` }); made.created = made.updated = START - (40 - i) * 30 * DAY }
  await w.connect()
  await w.window.turn("shop", "reads", true, { days: 100 }, ANNA)
  await w.later(READ_EVERY_MS, 3)
  expect(titles(w.all()).sort()).toEqual(["Issue 37", "Issue 38", "Issue 39"])
  // What is new comes in as ever.
  w.hub.issue({ title: "Issue 40" })
  await w.later()
  expect(w.all()).toHaveLength(4)
})

test("what a person here reports is understood, and stands before a crowd of strangers", () => {
  const { loop } = setup()
  for (let i = 0; i < 122; i++) loop.put(issue(i + 1, `Wish ${i}`, { kind: "wish" }))
  const own = numberOf(loop.put(wrote("Customers can pay with a card", { kind: "wish" })))
  expect(loop.get(own)).toMatchObject({ state: "ready", order: { place: 1 } })
  expect(rows(loop)[0]!.number).toBe(own)
})

test("an issue of five years ago is not fresh because it came in today", async () => {
  const w = world(), old = w.hub.issue({ title: "Old" })
  old.created = old.updated = START - 5 * 365 * DAY
  w.hub.issue({ title: "New" })
  await w.connect(); await w.on("reads")
  await w.later()
  const [first, second] = ["New", "Old"].map(title => w.all().find(one => one.title === title)!)
  for (const { number } of [first!, second!]) w.loop.look(number, { kind: "fault" }, ANNA)
  expect(w.one(first!.number).order.points).toBeGreaterThan(w.one(second!.number).order.points)
  expect(w.one(second!.number)).toMatchObject({ first: START - 5 * 365 * DAY })
  expect(w.one(second!.number).order.why).not.toContain("today")
})

test("reasons that are the same for all of them are not said, and what is not known is", () => {
  const { loop } = setup()
  const bad = numberOf(loop.put(wrote("Customers cannot pay", { severity: 3 }))), open = numberOf(loop.put(wrote("The page is slow", { severity: null }))), other = numberOf(loop.put(wrote("The page is grey", { severity: null })))
  const why = [bad, open, other].map(n => loop.get(n)!.order.why)
  expect(why[1]).toContain("Nobody has said yet how bad it is")
  expect(why[0]).not.toBe(why[1])
  for (const words of why) expect(words).not.toBe("")
})

test("a repair that stands still says why nothing else begins, and after a day a person hears it once", async () => {
  const { loop, engine, clock } = setup({ script: { endings: ["paused"] } })
  loop.set("shop", "itself", ANNA)
  const first = numberOf(loop.put(check("pays", { severity: 3 }))), second = numberOf(loop.put(check("prints")))
  await loop.tick()
  await loop.tick()
  expect(loop.get(first)).toMatchObject({ state: "working", reason: 'Goal G1 stands still and needs you: "Its budget is used up."' })
  expect(loop.get(second)!.itself.may).toBe(true)
  expect(loop.waits("shop")).toContain("G1")
  for (let i = 0; i < 3; i++) { clock.now += DAY; await loop.tick() }
  expect(engine.told().filter(({ kind }) => kind === "still")).toMatchObject([{ says: expect.stringContaining("Nothing else begins until goal G1 goes on or is canceled.") }])
})

test("\"not now\" is no invitation to ask the next question", async () => {
  const { loop, engine, clock } = setup()
  loop.set("shop", "ask", ANNA)
  const all = ["pays", "prints", "sends"].map(name => numberOf(loop.put(check(name))))
  await loop.tick()
  const asked = () => engine.told().filter(({ kind }) => kind === "asks")
  expect(asked()).toHaveLength(1)
  // Both answers stand in it, as something that can be typed.
  expect(asked()[0]!.says).toMatch(/Yes: daychain improvements:start im_\d+\. Not now: daychain improvements:later im_\d+/)
  loop.later(loop.asks("shop")!.number, ANNA)
  for (let i = 0; i < 20; i++) { clock.now += HOUR; await loop.tick() }
  expect(asked()).toHaveLength(1)
  clock.now += DAY
  await loop.tick()
  expect(asked()).toHaveLength(2)
  expect(all).toHaveLength(3)
})

test("nothing that a person wrote or read goes away by itself, and what does is told", async () => {
  const w = world(), mine = numberOf(w.loop.put(wrote("Customers can pay with a card", { kind: "wish" }))), read = numberOf(w.loop.put(issue(900, "A stranger's wish that Anna read"))), never = numberOf(w.loop.put(issue(901, "A stranger's wish that nobody read"))), gone = numberOf(w.loop.put(check("pays")))
  w.loop.look(read, {}, ANNA)
  w.clock.now += 91 * DAY
  await w.loop.tick()
  expect([mine, read, never, gone].map(n => w.loop.get(n)!.state)).toEqual(["ready", "ready", "quiet", "quiet"])
  expect(w.loop.list({ project: "shop" }).notes).toContainEqual(expect.stringContaining("Two old improvements were put away in the last week"))
  // An issue that is still open there is still true.
  const open = world()
  open.hub.issue({ title: "Open for long" })
  await open.connect(); await open.on("reads")
  await open.later()
  open.clock.now += 91 * DAY
  await open.loop.tick()
  expect(open.all()).toMatchObject([{ state: "new" }])
})

test("a repair that never got to the main branch is not called better, and somebody is asked whether it is in use", async () => {
  const { loop, engine, clock } = setup(), n = numberOf(loop.put(check("pays")))
  await loop.start(n, {}, ANNA)
  await loop.tick()
  clock.now += 40 * DAY
  await loop.tick()
  expect(loop.get(n)!.state).toBe("watching")
  expect(engine.told()).toMatchObject([{ kind: "used", says: expect.stringContaining(`daychain improvements:repaired im_${n}`) }])
  loop.repaired(n, { how: "said", note: "It is in use.", revision: null }, ANNA)
  clock.now += 13 * DAY
  await loop.tick()
  expect(loop.get(n)!.state).toBe("watching")
  clock.now += 2 * DAY
  await loop.tick()
  expect(loop.get(n)!.state).toBe("better")
})

test("what is found by words, and what looks alike is shown and never made one by itself", () => {
  const { loop } = setup()
  const basket = numberOf(loop.put(issue(1, "The basket is empty after a change of address"))), same = numberOf(loop.put(issue(2, "Basket empty when I change my address"))), other = numberOf(loop.put(issue(3, "The page of orders is grey")))
  numberOf(loop.put(check("basket is empty after a change of address")))
  expect(loop.saying("shop", "basket address")).toEqual(expect.arrayContaining([basket, same]))
  expect(loop.saying("shop", "basket address")).not.toContain(other)
  expect(loop.like(basket)).toMatchObject([{ number: same }])
  expect(rows(loop)).toHaveLength(4)
  // Somebody who says that two are not the same is not shown them again.
  loop.join(same, basket, "The same", ANNA)
  loop.part(same, ANNA)
  expect(loop.like(basket)).toEqual([])
})
