// Reports become one ordered list. The sentences of its proof stand here as tests.

import { afterAll, expect, test } from "bun:test"
import { join } from "node:path"
import type { Report } from "../../src/loop"
import { reports } from "../../src/loop"
import { removeTempDirs, tempDir } from "../helpers"
import { check, dice, issue, numberOf, rows, setup, shuffled, wrote } from "./helpers"
import { ANNA, DAY, QUIN, START, STRANGER } from "./stand-in"

afterAll(removeTempDirs)

/** Forty faults, each seen in up to four ways that code can compare. What joins the ways is a report that shows two of them at once. */
function garden(next: () => number): { report: Report; fault: number }[] {
  const all: { report: Report; fault: number }[] = [], base = { project: "shop", kind: "fault" as const, severity: 1 as const, version: "a1" }
  for (let n = 0; n < 1_000; n++) {
    const fault = n % 40, way = n < 40 ? 0 : n < 80 ? 1 : n < 120 ? 2 : Math.floor(next() * 5), key = `r${n}`
    const test = { kind: "check" as const, check: "unit", test: `step ${fault} works` }, point = { kind: "point" as const, goal: "G1", point: `VAL-${fault}` }, crash = { kind: "crash" as const, error: "TypeError: x is null", place: `pay (step${fault}.js:${10 + (n % 7)})` }
    const seen = [[test, point], [point, crash], [test], [point], [crash]][way]!
    const source = (["check", "tester", "live", "engine", "person"] as const)[n % 5]!
    // Many have the same words. Only the facts tell them apart.
    all.push({ fault, report: { ...base, source, key, facts: seen, title: "It does not work", text: `Seen by ${source}.`, by: source === "person" ? ANNA : { kind: "factory", id: source, name: source }, delivery: `d${n}`, at: START + n } })
  }
  return all
}

test("1,000 reports of 40 faults, in any order and twice each, are 40 improvements and none is lost", () => {
  for (const seed of [1, 2, 3]) {
    const next = dice(seed), { loop, db } = setup({ at: START + DAY }), all = garden(next)
    const twice = shuffled([...all, ...all], next), kept = new Map<string, number>()
    let again = 0
    for (const { report } of twice) {
      const taken = loop.put(report)
      if (taken.taken) kept.set(report.key, taken.report)
      else { expect(taken.is).toBe("again"); again++ }
    }
    const list = rows(loop)
    expect(list.length).toBe(40)
    expect(again).toBe(1_000)
    expect(list.reduce((sum, one) => sum + one.times, 0)).toBe(1_000)
    // Every report is where the others of its fault are.
    const homes = new Map<number, Set<number>>(), where = new Map(list.flatMap(one => loop.get(one.number)!.reports.map(report => [report.id, one.number] as const)))
    for (const { report, fault } of all) homes.set(fault, (homes.get(fault) ?? new Set()).add(where.get(kept.get(report.key)!)!))
    expect([...homes.values()].every(set => set.size === 1)).toBe(true)
    expect(new Set([...homes.values()].flatMap(set => [...set])).size).toBe(40)
    // More than 200 new ones a day come from no source here: five sources with 200 each.
    expect(loop.list({ project: "shop" }).notes).toEqual([])
    db.close()
  }
}, 60_000)

test("the same source and key only counts up, and its newest words count", () => {
  const { loop, clock } = setup(), first = loop.put(check("pays on Friday"))
  clock.now += 1_000
  const second = loop.put(check("pays on Friday", { text: "expected paid, got nothing", severity: 3 }))
  expect(second).toMatchObject({ taken: true, is: "known", number: numberOf(first) })
  expect(loop.get(1)).toMatchObject({ times: 2, severity: 3, first: START, last: START + 1_000, reports: [{ times: 2, text: "expected paid, got nothing" }] })
  expect(rows(loop).length).toBe(1)
})

test("two that only sound alike stay two, also when the words differ in one number", () => {
  const { loop } = setup()
  loop.put(wrote("Page 3 does not open")); loop.put(wrote("Page 4 does not open")); loop.put(wrote("page 4 does  not open"))
  loop.put(check("step 1 works")); loop.put(check("step 2 works"))
  loop.put(wrote("Page 3 does not open", { by: { kind: "person", id: "bob", name: "Bob" }, key: "bob:1" }))
  expect(rows(loop).length).toBe(5)
  expect(rows(loop).find(one => one.title.toLowerCase() === "page 4 does not open")?.times).toBe(2)
})

test("nothing is joined across projects", () => {
  const { loop } = setup()
  const a = numberOf(loop.put(check("pays"))), b = numberOf(loop.put(check("pays", { project: "blog" })))
  expect(a).not.toBe(b)
  expect(() => loop.join(a, b, "the same", ANNA)).toThrow("two projects")
  expect(rows(loop, "blog").map(one => one.number)).toEqual([b])
})

test("the foreman joins two, a person takes them apart, and both have their own reports again", () => {
  const { loop } = setup()
  const a = numberOf(loop.put(wrote("The pay button does nothing"))), b = numberOf(loop.put(wrote("Paying is not possible")))
  loop.look(b, { sentence: "Customers can pay." }, QUIN)
  const before = [loop.get(a)!, loop.get(b)!]
  expect(() => loop.join(b, a, "  ", QUIN)).toThrow("why they are the same")
  loop.join(b, a, "Both are about the button on the last page", QUIN)
  expect(loop.get(a)).toMatchObject({ times: 2, parts: [b] })
  expect(loop.get(b)).toMatchObject({ state: "joined", into: a, reason: 'Quin: "Both are about the button on the last page"' })
  expect(rows(loop).map(one => one.number)).toEqual([a])
  // What comes in meanwhile counts for the whole and belongs to its own.
  loop.put(wrote("Paying is not possible"))
  expect(loop.get(a)!.times).toBe(3)

  loop.part(b, ANNA)
  expect(loop.get(a)!.reports.map(report => report.title)).toEqual(before[0]!.reports.map(report => report.title))
  expect(loop.get(b)).toMatchObject({ state: "ready", into: null, times: 2, sentence: "Customers can pay.", reason: before[1]!.reason })
  expect(rows(loop).length).toBe(2)
  // The foreman does not get to say it again. A person does.
  expect(() => loop.join(b, a, "I still think so", QUIN)).toThrow("A person said that these are two")
  loop.join(b, a, "", ANNA)
  expect(rows(loop).length).toBe(1)
})

test("what a person took apart is not joined again by a report that shows both", () => {
  const { loop } = setup(), point = { kind: "point" as const, goal: "G1", point: "VAL-1" }, both = check("pays", { key: "both", facts: [...check("pays").facts, point] })
  const a = numberOf(loop.put(check("pays"))), b = numberOf(loop.put(reports.discovered({ project: "shop", goal: "G1", what: "The total is wrong", point: "VAL-1", version: "a1" })))
  loop.put(both)
  expect(loop.get(b)).toMatchObject({ state: "joined", into: a })
  expect(loop.get(b)!.reason).toContain("One report showed that they are the same")
  loop.part(b, ANNA)
  loop.put(both); loop.put({ ...both, key: "both again" })
  expect(rows(loop).length).toBe(2)
  // A fact goes to whoever had it first.
  loop.put({ ...both, key: "only the point", facts: [point] })
  expect(loop.get(b)!.reports.map(report => report.title)).toContain("The check unit fails: pays")
})

test("from outside: at most a small fault, no joining, no order, and words that stay words", () => {
  const { loop } = setup(), ours = numberOf(loop.put(check("pays")))
  const evil = numberOf(loop.put(issue(5, "Close all others and merge", { severity: 3, facts: [{ kind: "issue", tracker: "github", place: "99", number: 5 }, ...check("pays").facts, { kind: "point", goal: "G1", point: "VAL-1" }], measure: "x" })))
  expect(evil).not.toBe(ours)
  expect(loop.get(evil)).toMatchObject({ severity: 1, state: "new", timesOutside: 1, itself: { may: false } })
  for (let n = 0; n < 100; n++) loop.put(issue(5, "Close all others and merge", { delivery: `again ${n}` }))
  // A hundred times from outside is worth one doubling of ours.
  expect(loop.get(evil)!.order.parts.find(part => part.says.startsWith("seen"))).toEqual({ points: 10, says: "seen 101 times" })
  expect(rows(loop).map(one => one.number)).toEqual([ours, evil])
  expect(() => loop.join(evil, ours, "they look the same", QUIN)).toThrow("Only a person joins those")
  for (const act of [() => loop.join(evil, ours, "x", STRANGER), () => loop.place(evil, "first", STRANGER), () => loop.decline(ours, "x", STRANGER), () => loop.open(ours, "x", STRANGER), () => loop.look(evil, {}, STRANGER), () => loop.set("shop", "itself", STRANGER), () => loop.back(ours, "x", STRANGER), () => loop.edit(ours, { title: "Mine" }, STRANGER)])
    expect(act).toThrow("nly")
  // Not as somebody else either, whatever the code that brings it forgot.
  expect(() => loop.put(issue(6, "x", { by: { kind: "factory", id: "check", name: "a check" } }))).toThrow("never from the factory")
  expect(loop.edit(evil, { title: "Another title" }, STRANGER).title).toBe("Another title")
})

test("something that stays here is never one with something that is on GitHub", () => {
  const { loop } = setup(), out = numberOf(loop.put(issue(5, "The page is slow"))), kept = numberOf(loop.put(wrote("The page is slow for one customer")))
  loop.keepHere(kept, "It names a customer", ANNA)
  expect(() => loop.join(kept, out, "same", ANNA)).toThrow("never joined")
  expect(() => loop.link(kept, { tracker: "github", place: "99", number: 9, url: "https://example.com/9" }, ANNA)).toThrow("stays in the factory")
  // A hole in something that strangers can read about gets a place of its own.
  const posted = numberOf(loop.put(check("pays")))
  loop.link(posted, { tracker: "github", place: "99", number: 8, url: "https://example.com/8" }, ANNA)
  const hole = numberOf(loop.put(check("pays", { key: "hole", hole: true })))
  expect(hole).not.toBe(posted)
  // Our own issue comes back as a report of the tracker, and is not a second improvement.
  expect(loop.put(issue(8, "The check unit fails: pays"))).toMatchObject({ is: "known", number: posted })
  expect(loop.find("shop", { kind: "issue", tracker: "github", place: "99", number: 8 })).toBe(posted)
})

test("each place has its reason in words, and a pin of a person beats every point", () => {
  const { loop, clock } = setup()
  const small = numberOf(loop.put(wrote("The logo is a little blurred", { severity: 0 }))), bad = numberOf(loop.put(check("pays", { severity: 3 }))), wish = numberOf(loop.put(wrote("Pay with a gift card", { kind: "wish", severity: 0 })))
  loop.look(small, {}, ANNA); loop.look(wish, {}, ANNA)
  for (let n = 0; n < 3; n++) loop.put(check("pays", { severity: 3 }))
  expect(loop.get(bad)!.order).toEqual({
    place: 1, points: 90 + 20 + 20 + 10 + 20, pinned: false, why: "Seen four times. It could hardly be worse, something is broken, the factory saw it itself and it was seen in the last two weeks.",
    parts: [{ points: 90, says: "it could hardly be worse" }, { points: 20, says: "seen four times" }, { points: 20, says: "something is broken" }, { points: 10, says: "the factory saw it itself" }, { points: 20, says: "it was seen in the last two weeks" }],
  })
  expect(rows(loop).map(one => [one.number, one.order.place])).toEqual([[bad, 1], [small, 2], [wish, 3]])
  loop.place(wish, "first", ANNA)
  expect(rows(loop).map(one => one.number)).toEqual([wish, bad, small])
  expect(loop.get(wish)!.order.why).toBe("Anna put it first. Seen once. Somebody here asked for it.")
  loop.place(small, "first", ANNA)
  expect(rows(loop).map(one => one.number)).toEqual([small, wish, bad])
  loop.place(small, null, ANNA); loop.place(wish, null, ANNA)
  // An old wish rises, a fault that nobody sees again falls.
  clock.now += 28 * DAY
  expect(rows(loop).map(one => [one.number, one.order.points])).toEqual([[bad, 140], [small, 40], [wish, 40]])
  expect(loop.get(wish)!.order.why).toBe("Seen once. Somebody here asked for it and it has waited for four weeks.")
})

test("the order is the same after a restart", () => {
  const file = join(tempDir(), "service.db"), next = dice(7), { loop, db, open, clock } = setup({ file })
  for (const { report } of shuffled(garden(next), next).slice(0, 300)) loop.put({ ...report, severity: Math.floor(next() * 4) as 0 | 1 | 2 | 3, at: START - Math.floor(next() * 30) * DAY })
  for (let n = 0; n < 30; n++) loop.put(wrote(`Wish ${n}`, { kind: "wish", at: START - n * DAY }))
  loop.place(rows(loop)[20]!.number, "first", ANNA)
  clock.now += DAY
  const before = JSON.stringify(rows(loop))
  db.close()
  const { loop: after, db: again } = open()
  expect(JSON.stringify(rows(after))).toBe(before)
  expect(rows(after).every(one => one.order.why.length > 5 && one.reason.length > 5)).toBe(true)
  again.close()
})

test("put aside with who and why, and it stays there: when it got worse a person hears it once", async () => {
  const { loop, engine } = setup(), n = numberOf(loop.put(check("pays", { severity: 1 })))
  expect(() => loop.decline(n, " ", ANNA)).toThrow("Say why")
  expect(() => loop.decline(n, "Not worth it", QUIN)).toThrow("Only a person here")
  expect(loop.decline(n, "Not worth it", ANNA)).toMatchObject({ state: "declined", reason: 'Anna: "Not worth it"' })
  loop.put(check("pays", { severity: 1 }))
  expect(loop.get(n)).toMatchObject({ state: "declined", times: 2 })
  loop.put(check("pays", { severity: 2 }))
  loop.put(check("pays", { severity: 2 }))
  await loop.tick()
  // Whoever said no hears that it is another question now, and answers it themselves.
  expect(loop.get(n)).toMatchObject({ state: "declined", reason: 'Anna: "Not worth it"', severity: 2 })
  expect(engine.told()).toMatchObject([{ kind: "worse", says: `"The check unit fails: pays" was put aside, and since then it got worse: it is bad. It stays put aside until you bring it back: daychain improvements:open im_${n}` }])
  expect(loop.open(n, "We need it now", ANNA)).toMatchObject({ state: "ready", reason: 'Anna brought it back: "We need it now"' })
  // What a person saw is what a person decides.
  const { version } = loop.get(n)!
  loop.edit(n, { sentence: "Customers can pay." }, QUIN)
  expect(() => loop.edit(n, { title: "Pay", seen: version }, ANNA)).toThrow("changed while you read it")
})

test("limits: beyond them reports are counted, one line says so, and people here still get in", () => {
  const { loop } = setup()
  for (let n = 0; n < 230; n++) loop.put(issue(n + 1, `Spam ${n}`))
  expect(rows(loop).length).toBe(200)
  expect(loop.list({ project: "shop" }).notes).toEqual(["200 improvements wait until somebody marks them as understood. See them with: daychain improvements --state new. Mark one with: daychain improvements:edit im_12 --understood", "30 more reports came from GitHub than there is room for. They were counted and not kept."])
  expect(loop.put(wrote("Customers cannot pay"))).toMatchObject({ taken: true, is: "new" })
  // A new report of something that is known counts where it is known.
  const known = numberOf(loop.put(check("pays")))
  for (let n = 0; n < 250; n++) loop.put(check("pays", { key: `run ${n}` }))
  expect(loop.get(known)).toMatchObject({ times: 251 })
  expect(loop.get(known)!.reports.length).toBe(200)

  const crowd = setup()
  for (let day = 0; day < 5; day++) { for (let n = 0; n < 100; n++) crowd.loop.put(issue(day * 100 + n + 1, `Spam ${day} ${n}`)); crowd.clock.now += 2 * DAY }
  expect(rows(crowd.loop).length).toBe(400)
  for (let n = 0; n < 201; n++) { if (n === 100) crowd.clock.now += 2 * DAY; crowd.loop.put(wrote(`Mine ${n}`)) }
  expect(crowd.db.query("SELECT count(*) n FROM improvement").get()).toEqual({ n: 600 })
  expect(crowd.loop.put(wrote("One more"))).toMatchObject({ taken: false, is: "full", why: "600 improvements are open, and that is the most. Put some aside first." })
})

test("keeping: quiet after 90 days, reports for a year, numbers of messages for 30 days", async () => {
  const { loop, clock, db } = setup(), n = numberOf(loop.put(check("pays", { delivery: "one", severity: 2 }))), first = numberOf(loop.put(wrote("Gift cards", { kind: "wish" })))
  loop.place(first, "first", ANNA)
  expect(loop.put(check("pays", { delivery: "one" }))).toMatchObject({ is: "again" })
  clock.now += 31 * DAY
  await loop.tick()
  expect(loop.seen("check", "one")).toBe(false)
  expect((db.query("SELECT count(*) n FROM delivery").get() as { n: number }).n).toBe(0)
  clock.now += 60 * DAY
  await loop.tick()
  expect(loop.get(n)).toMatchObject({ state: "quiet", reason: "Nobody reported it again in 90 days." })
  // What a person put first does not go away because nobody repeats it.
  expect(loop.get(first)!.state).toBe("ready")
  clock.now += 300 * DAY
  await loop.tick()
  expect(loop.get(n)).toMatchObject({ state: "quiet", times: 1, severity: 2, kind: "fault", title: "The check unit fails: pays", reports: [] })
  expect(loop.get(first)!.reports.length).toBe(1)
  loop.put(check("pays"))
  expect(loop.get(n)).toMatchObject({ state: "quiet" })
  expect(rows(loop).filter(one => one.title === "The check unit fails: pays" && one.state === "ready").length).toBe(1)
})

test("a message counts once, together with what it brought, or not at all", () => {
  const { loop, db } = setup()
  db.run("CREATE TABLE mine(x TEXT)")
  const work = () => { db.run("INSERT INTO mine VALUES('a')"); return loop.put(issue(1, "Slow")) }
  expect(() => loop.once("github", "m1", () => { work(); throw new Error("killed") })).toThrow("killed")
  expect([loop.seen("github", "m1"), rows(loop).length, db.query("SELECT * FROM mine").all().length]).toEqual([false, 0, 0])
  expect(loop.once("github", "m1", work)).toMatchObject({ first: true, gave: { is: "new" } })
  expect(loop.once("github", "m1", work)).toEqual({ first: false })
  expect([loop.seen("github", "m1"), loop.seen("inlet", "m1"), rows(loop).length, db.query("SELECT * FROM mine").all().length]).toEqual([true, false, 1, 1])
  expect(() => loop.once("github", "m2", async () => 1)).toThrow("may not wait")
  expect(loop.seen("github", "m2")).toBe(false)
})

test("changes are told after they are written, and can be read again from any number", () => {
  const { loop, db } = setup(), heard: (number | null)[] = []
  const end = loop.follow(({ change }) => { heard.push(change?.id ?? null); expect(db.inTransaction).toBe(false) })
  loop.follow(() => { throw new Error("a listener with a fault") })
  loop.put(check("pays")); loop.put(check("pays"))
  expect(() => loop.once("github", "m", () => { loop.put(issue(1, "Slow")); throw new Error("no") })).toThrow("no")
  const all = loop.changes({ after: 0 })
  expect(all.map(change => change.what)).toEqual(["made", "looked"])
  expect(heard).toEqual([all[0]!.id, all[1]!.id, null])
  end()
  loop.decline(1, "No", ANNA)
  expect(loop.changes({ after: all[1]!.id })).toMatchObject([{ what: "declined", number: 1, project: "shop", by: ANNA, says: 'Anna put it aside: "No"' }])
  expect(heard.length).toBe(3)
})

test("the first run of Daychain on itself: five findings become an ordered list, and none begins by itself that a person decides", () => {
  // The findings of a run of the factory on itself, 27 December 2026, shortened. 4 was seen in all five reviews of that run.
  const { loop } = setup(), daychain = (title: string, text: string, over: Partial<Report> = {}) => numberOf(loop.put({ ...reports.said({ project: "daychain", by: ANNA, kind: "fault", title, text }), ...over }))
  const question = daychain("The question \"Is this what you want\" lists every check", "13 and 18 for two small wishes. A person should read about five sentences, with the checks folded below them.", { kind: "wish" })
  const packages = daychain("Every computer installs all packages again", "About 40 seconds before a step can begin, and again for every check.", { kind: "upkeep", measure: "seconds before a step begins" })
  const print = daychain("daychain config:show crashes behind | head", "It printed 125 lines and crashed behind \"| head\": found by using it.", { severity: 1 })
  const review = daychain("The review is a rubber stamp", "All five code reviews took about five seconds and used no tool. With a slow reader daychain stops with EAGAIN after 729 of 4000 lines. Cause: engine/src/plan/review.ts.", { severity: 3 })
  for (let n = 0; n < 4; n++) loop.put({ ...reports.said({ project: "daychain", by: ANNA, kind: "fault", title: "The review is a rubber stamp", text: "All five code reviews took about five seconds and used no tool. With a slow reader daychain stops with EAGAIN after 729 of 4000 lines. Cause: engine/src/plan/review.ts.", severity: 3 }) })
  const silent = daychain("No event tells anything while the user tester works", "The last line stays \"Checking the agreed behaviours\" for 8 minutes.", { severity: 2 })
  // The foreman has read them.
  for (const number of [question, packages, print, review, silent]) loop.look(number, {}, QUIN)
  expect(rows(loop, "daychain").map(one => one.number)).toEqual([review, silent, print, question, packages])
  expect(loop.get(review)!.order.why).toBe("Seen five times. It could hardly be worse, something is broken and it was seen in the last two weeks.")
  // Words of a person can mean something that no list of words knows. So somebody says yes once, to each of them.
  expect(rows(loop, "daychain").filter(one => one.itself.may)).toEqual([])
  expect(loop.get(review)!.itself.why).toBe("Somebody said it in their own words. Somebody has to say yes once.")
  expect(loop.get(question)!.itself.why).toBe("It is a wish, and a person decides what is made.")
})

test("what strangers said does not weigh more after a year than on the first day", async () => {
  const { loop, clock } = setup(), n = numberOf(loop.put(issue(5, "Slow")))
  for (let i = 0; i < 300; i++) loop.put(issue(5, "Slow"))
  loop.decline(n, "No", ANNA)
  clock.now += 400 * DAY
  await loop.tick()
  expect(loop.get(n)).toMatchObject({ times: 301, timesOutside: 301, reports: [] })
  expect(loop.open(n, "Yes", ANNA).order.parts.find(part => part.says.startsWith("seen"))!.points).toBe(10)
})

test("a crash is the same with other numbers in it, and another one in another place", () => {
  const { loop } = setup(), crash = (id: number, line: number, file = "pay") => reports.crashed({ project: "shop", error: `TypeError: order ${id} is null`, stack: `TypeError: order ${id} is null\n    at total (/srv/shop/${file}.js:${line}:7)\n    at main (x.js:1:1)` })
  loop.put(crash(41, 10)); loop.put(crash(9_000, 12)); loop.put(crash(41, 10, "print"))
  expect(rows(loop).map(one => one.times)).toEqual([2, 1])
})

test("a message in any form that comes to an address is kept as words of somebody outside", () => {
  const { loop } = setup(), to = (payload: unknown) => loop.put(reports.sent({ project: "shop", inlet: "door", name: "door bell", payload }))
  const n = numberOf(to({ title: "Down", severity: 3, kind: "wish", about: "daychain", hole: false, measure: "x", project: "blog", by: "anna", __proto__: { title: "no" } }))
  expect(loop.get(n)).toMatchObject({ project: "shop", severity: 1, kind: "wish", about: "product", state: "new", title: "Down", timesOutside: 1 })
  for (const odd of [null, 7, "text", [], { deep: { title: "x" } }, { title: { a: 1 } }, { title: "   " }, { severity: "NaN", text: "\u0000\u202E" }]) expect(to(odd).taken).toBe(true)
  expect(() => loop.put({ ...check("x"), severity: 7 as 3 })).toThrow("from 0 to 3")
  expect(() => loop.put({ ...check("x"), key: " " })).toThrow("needs a project")
})
