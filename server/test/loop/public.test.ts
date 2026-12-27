// What may leave the factory. Each forbidden thing is planted everywhere that somebody can write, and then looked for in all that goes out.

import { expect, test } from "bun:test"
import type { PublicText } from "../../src/loop"
import { check, issue, numberOf, setup, wrote } from "./helpers"
import { ANNA, DAY, QUIN, standIn } from "./stand-in"

// Put together here, so that no file of this repository has something in it that looks like a real key.
const KEY = ["sk", "live", "4eC39HqLyjWDarjtT1zdp7dc"].join("_"), GITHUB = `ghp_${"a1B2c3D4e5F6".repeat(3)}`
const SECRETS: Record<string, string> = {
  key: KEY, "GitHub key": GITHUB, mail: "piet@example.org", home: "/Users/anna/shop/src/pay.ts", drive: "/Volumes/WORK/shop", temporary: "/private/tmp/run-7/log.txt", windows: "C:\\Users\\anna\\shop.log", short: "~/shop/.env",
  money: "$12.40", euro: "€ 1.250,00", words: "14 dollars", model: "claude-opus-5-1", other: "gpt-6-mini", person: "Anna de Vries", customer: "Bakery Jansen", tokens: "120,000 tokens",
}
const all = Object.values(SECRETS).join(" and ")
const out = (text: PublicText): string => { if (!text.ok) throw new Error(text.why); return JSON.stringify(text) }

test("a key, a path, money, a model and a name do not get out, wherever they were written", async () => {
  const { loop, engine, clock } = setup({ script: { main: true, hide: ["Anna", "Anna de Vries", "Bakery Jansen"] } })
  const own = engine.factory.goal
  engine.factory.goal = async (project, goal) => { const is = (await own(project, goal))!; return { ...is, reason: all, points: [...is.points, ...is.points.map(point => ({ ...point, what: `${point.what}: ${all}` }))] } }
  const n = numberOf(loop.put(check(`pays ${all}`, { text: all, paths: [SECRETS.home!] })))
  loop.put(issue(5, all))
  const look = (): PublicText[] => [loop.textFor(n, { public: true }), loop.textFor(n, { public: false })], seen = look()
  loop.look(n, { title: `Paying ${all}`, sentence: `Better for ${all}` }, QUIN)
  seen.push(...look())
  // Where strangers read, nothing is patched up. Somebody writes it so that everybody may read it.
  expect(seen.map(text => text.ok)).toEqual([false, true, false, true])
  for (const text of seen) if (!text.ok) expect(text.why).toMatch(/^Strangers can read that place, and its title or its sentence names .*\. Write them so that everybody may read them\.$/)
  loop.edit(n, { title: "Customers can pay on Fridays", sentence: "Whoever buys on a Friday gets a bill." }, ANNA)
  await loop.start(n, {}, ANNA)
  seen.push(...look())
  await loop.tick()
  seen.push(...look())
  // Points that name something are left out, and it says how many.
  expect(loop.textFor(n, { public: true })).toMatchObject({ proof: ["Proven on 27 December 2026: four points.", "Customers can pay on Fridays", "The amount is right on every day", "Two more points are not told here."] })
  await loop.tick()
  clock.now += 15 * DAY
  await loop.tick()
  seen.push(...look())
  expect(loop.get(n)!.state).toBe("better")
  expect(seen.length).toBe(10)
  for (const one of seen) for (const [what, secret] of Object.entries(SECRETS)) { const text = JSON.stringify(one); expect([what, text.includes(secret) || text.includes(JSON.stringify(secret).slice(1, -1))]).toEqual([what, false]) }
  // Nothing of a report goes out except a title, and no file of the project by its place on this computer.
  for (const one of seen) for (const word of ["anna", "Jansen", "1.250", "pay.ts", "shop.log", "run-7", "expected paid"]) expect([word, JSON.stringify(one).toLowerCase().includes(word.toLowerCase())]).toEqual([word, false])
  // Keys are gone before anything is stored.
  expect(JSON.stringify(loop.get(n)!.reports)).not.toContain(KEY)
  expect(JSON.stringify(engine.goals())).not.toContain(KEY)
})

test("what goes out can be read, and an issue may only be closed with proof on the main branch", async () => {
  const { loop, engine, clock } = setup(), n = numberOf(loop.put(check("pays"))), text = () => loop.textFor(n, { public: true })
  loop.look(n, { title: "Customers can pay on Fridays", sentence: "Whoever buys on a Friday gets a bill." }, QUIN)
  expect(text()).toEqual({ ok: true, title: "Customers can pay on Fridays", sentence: "Whoever buys on a Friday gets a bill.", state: "ready", says: "Understood. It is in the order of what comes next.", proof: [], revision: null, mayClose: false })
  await loop.start(n, {}, ANNA)
  await loop.tick()
  expect(text()).toMatchObject({ state: "watching", proof: ["Proven on 27 December 2026: two points.", "Customers can pay on Fridays", "The amount is right on every day"], revision: null, mayClose: false })
  engine.script.main = true
  clock.now += 3_600_000
  await loop.tick()
  expect(text()).toMatchObject({ state: "watching", revision: "c1", mayClose: true })
  loop.back(n, "Still there", ANNA)
  expect(text()).toMatchObject({ state: "ready", proof: [], mayClose: false })
  // Said by a person is no proof.
  loop.repaired(n, { how: "said", note: "x", revision: "c9" }, ANNA)
  clock.now += 3_600_000
  await loop.tick()
  expect(text()).toMatchObject({ proof: ["Said to be repaired on 27 December 2026. The factory has not proven it."], mayClose: false })
})

test("a hole in security and what somebody keeps here do not go out, and it says why", () => {
  const { loop } = setup(), hole = numberOf(loop.put(wrote("You can read the orders of other customers"))), kept = numberOf(loop.put(wrote("The page is slow")))
  expect(loop.textFor(hole, { public: true })).toEqual({ ok: false, why: "It is about a hole in security, and strangers can read that place. It stays here until it is repaired and somebody decides otherwise." })
  expect(loop.textFor(hole, { public: false }).ok).toBe(true)
  // Other words later do not make it harmless.
  loop.edit(hole, { title: "Orders" }, ANNA)
  expect(loop.textFor(hole, { public: true }).ok).toBe(false)
  loop.keepHere(kept, "It is about a customer", QUIN)
  expect([loop.textFor(kept, { public: true }).ok, loop.textFor(kept, { public: false }).ok]).toEqual([false, false])
  expect(() => loop.keepHere(kept, null, QUIN)).toThrow("Only a person here")
  loop.keepHere(kept, null, ANNA)
  expect(loop.textFor(kept, { public: true }).ok).toBe(true)
  // Also when it is joined with one that may go out.
  const other = numberOf(loop.put(wrote("The list is slow")))
  loop.join(hole, other, "same", ANNA)
  expect(loop.textFor(other, { public: true }).ok).toBe(false)
})

test("the stand-in keeps the promise that the real engine has to keep: one pointer, one goal", async () => {
  const { factory, goals } = standIn(), order = { pointer: "p", title: "t", text: "x", budgetUsd: null, by: null }
  expect([(await factory.start("shop", order)).goal, (await factory.start("shop", order)).goal, await factory.begun("shop", "p"), await factory.begun("shop", "q")]).toEqual(["G1", "G1", "G1", null])
  expect(goals().length).toBe(1)
})
