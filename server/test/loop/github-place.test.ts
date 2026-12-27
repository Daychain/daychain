// The window on GitHub when people do something there: the repository gets another name, owner or door, issues go away, comments are changed, issues
// are closed and opened again by people who may decide and by people who may not.

import { afterEach, expect, test } from "bun:test"
import { check } from "./helpers"
import type { Repository } from "./github-stand-in"
import { ANNA, DAY, HOUR, KEY, LOOK_AFTER_MS, QUIN, READ_EVERY_MS, finish, world, type World } from "./github-world"

afterEach(finish)

const refusal = async (work: () => unknown): Promise<{ code: string; message: string; now?: any }> => { try { await work() } catch (error) { return error as never } throw new Error("It was allowed.") }
/** One issue with our comment under it, everything switched on and nothing left to do. */
async function going(): Promise<World & { number: number }> {
  const w = world()
  w.hub.issue({ title: "Paying fails on Fridays" })
  await w.connect(); await w.on("reads", "remarks", "issues")
  await w.later()
  const { number } = w.all()[0]!
  w.look(number)
  await w.later(READ_EVERY_MS, 2)
  expect(w.hub.repository.issues[0]!.comments.length).toBe(1)
  return Object.assign(w, { number })
}
/** Something new to say in both ways of writing. */
const news = (w: World & { number: number }, n = 1) => { w.loop.edit(w.number, { sentence: `Said ${n} times.` }, ANNA); w.loop.put(check(`cart.test.ts > case ${n}`)) }

test("another name with the same owner and number is the same repository", async () => {
  const w = await going(), before = w.hub.changes().length
  w.hub.rename(w.hub.repository, { name: "greenhouse" })
  w.hub.issue({ title: "After the new name" })
  news(w)
  await w.later(READ_EVERY_MS, 2)
  expect(w.window.get("shop")).toMatchObject({ name: "garden/greenhouse", asks: null, switches: { reads: true, remarks: true, issues: true } })
  expect(w.all().some(one => one.title === "After the new name")).toBe(true)
  expect(w.hub.changes().length).toBe(before + 2)
  expect(w.told).toEqual([])
})

test("with another owner nothing is written until a person looked at the texts again; reading goes on", async () => {
  const w = await going(), before = w.hub.changes().length
  w.hub.rename(w.hub.repository, { owner: "stranger-inc" })
  news(w)
  w.hub.issue({ title: "After the move" })
  await w.later(READ_EVERY_MS, 12)
  expect(w.hub.changes().length).toBe(before)
  const shown = w.window.get("shop")!
  expect(shown.switches).toEqual({ reads: true, remarks: false, issues: false })
  expect(shown.asks).toContain("belongs to stranger-inc now")
  expect(w.told).toMatchObject([{ news: "github:shop:asks", kind: "asks" }])
  expect(w.all().some(one => one.title === "After the move")).toBe(true)
  await w.on("remarks")
  await w.later()
  expect(w.window.get("shop")).toMatchObject({ asks: null, switches: { reads: true, remarks: true, issues: false } })
  expect(w.cleared).toContain("github:shop:asks")
  expect(w.hub.repository.issues[0]!.comments[0]!.body).toContain("Said 1 times.")
  await w.later(HOUR, 3)
  expect(w.told.length).toBe(1)
})

test("another repository under the same name gets nothing, and nothing is taken from it", async () => {
  const w = await going(), before = w.hub.changes().length
  w.hub.repository.name = "old"
  const other: Repository = { id: 8002, owner: "garden", name: "shop", private: true, archived: false, issuesOn: true, issues: [] }
  w.hub.state.repositories.push(other)
  w.hub.issue({ title: "From somebody else's list" }, other)
  news(w)
  await w.later(READ_EVERY_MS, 12)
  expect(w.hub.changes().length).toBe(before)
  expect(w.window.get("shop")).toMatchObject({ switches: { reads: false, remarks: false, issues: false } })
  expect(w.window.get("shop")!.asks).toContain("is another repository now")
  expect(w.all().some(one => one.title.includes("somebody else"))).toBe(false)
  for (const which of ["reads", "remarks", "issues"] as const) expect((await refusal(() => w.window.turn("shop", which, true, { seen: "x" }, ANNA))).code).toBe("not-now")
})

test("a repository that becomes public switches the writing off before the next text, also in the middle of a round", async () => {
  const w = await going()
  for (let i = 1; i <= 4; i++) w.loop.put(check(`cart.test.ts > case ${i}`))
  w.loop.edit(w.number, { sentence: "Before." }, ANNA)
  // It becomes public right after the first text of this round arrived.
  const log = w.hub.state.log, push = log.push.bind(log), from = w.hub.changes().length
  log.push = (...lines) => { if (lines[0]!.method !== "GET") w.hub.repository.private = false; return push(...lines) }
  await w.later(READ_EVERY_MS, 12)
  expect(w.hub.changes().length).toBe(from + 1)
  const shown = w.window.get("shop")!
  expect(shown.switches).toEqual({ reads: true, remarks: false, issues: false })
  expect(shown.asks).toContain("is public now: everybody can read it")
  expect(w.told.length).toBe(1)
  // The texts are looked at as they are for a public place, and what was seen for the private one is no yes for it.
  const seen = await w.window.preview("shop", "issues")
  expect(seen.public).toBe(true)
  await w.window.turn("shop", "issues", true, { seen: seen.seen }, ANNA)
  await w.later()
  expect(w.window.get("shop")).toMatchObject({ public: true, asks: null })
  expect(w.hub.repository.issues.length).toBe(4)
  // Private again is only safer.
  w.hub.repository.private = true
  await w.later(READ_EVERY_MS)
  expect(w.window.get("shop")).toMatchObject({ public: false, asks: null, switches: { issues: true } })
})

test("an archive and a repository without issues are written to when they are open again, and said so until then", async () => {
  for (const [closed, open, says] of [[{ archived: true }, { archived: false }, "is an archive"], [{ issuesOn: false }, { issuesOn: true }, "takes no issues"]] as const) {
    const w = await going(), before = w.hub.changes().length
    Object.assign(w.hub.repository, closed)
    news(w)
    await w.later(READ_EVERY_MS, 12)
    expect(w.hub.changes().length).toBe(before)
    expect(w.window.get("shop")!.trouble).toContain(says)
    Object.assign(w.hub.repository, open)
    await w.later(HOUR, 3)
    expect(w.hub.changes().length).toBe(before + 2)
    expect(w.window.get("shop")!.trouble).toBeNull()
  }
})

test("an issue that was moved, deleted, hidden or locked gets nothing more, and the others go on", async () => {
  for (const [away, says] of [[{ repository: 8002, number: 5 }, "moved to another repository"], ["deleted", "was deleted"], ["hidden", "not there any more"]] as const) {
    const w = await going(), before = w.hub.changes().length
    w.hub.repository.issues[0]!.away = away
    news(w)
    await w.later(READ_EVERY_MS, 3)
    expect(w.hub.changes().slice(before).map(({ path }) => path)).toEqual(["/repos/garden/shop/issues"])
    expect(w.window.get("shop")!.notes).toMatchObject([{ issue: 1, stopped: true, says: expect.stringContaining(says) }])
    // What was reported stays reported.
    expect(w.one(w.number).state).toBe("ready")
  }
  const w = world()
  w.hub.issue({ title: "Everybody shouts here", locked: true })
  await w.connect(); await w.on("reads", "remarks")
  await w.later()
  w.look(w.all()[0]!.number)
  await w.later(READ_EVERY_MS, 3)
  expect(w.hub.changes()).toEqual([])
  expect(w.window.get("shop")!.notes[0]!.says).toContain("locked")

  // Locked after our comment was there, and the key may not write under it: that is one issue, and not the end of all writing.
  const v = await going()
  v.hub.repository.issues[0]!.locked = true
  v.hub.state.keys.get(KEY)!.role = "triage"
  news(v)
  await v.later(READ_EVERY_MS, 3)
  expect(v.window.get("shop")).toMatchObject({ trouble: null, notes: [{ issue: 1, stopped: true }] })
  expect(v.hub.repository.issues.length).toBe(2)
})

test("an issue that goes away while nothing else happens is noticed within some days", async () => {
  const w = await going()
  w.hub.repository.issues[0]!.away = "deleted"
  await w.later(DAY + HOUR, 2)
  expect(w.window.get("shop")!.notes).toMatchObject([{ issue: 1, stopped: true }])
})

test("a comment of ours that somebody changed or removed is left alone until a person says otherwise", async () => {
  const w = await going(), issue = w.hub.repository.issues[0]!, before = w.hub.changes().length
  issue.comments[0]!.body = "I tidied this up."
  news(w, 1)
  await w.later(READ_EVERY_MS, 3)
  expect(issue.comments.map(({ body }) => body)).toEqual(["I tidied this up."])
  expect(w.window.get("shop")!.notes).toMatchObject([{ issue: 1, stopped: true, says: expect.stringContaining("Somebody changed our comment") }])
  expect((await refusal(() => w.window.again("shop", 1, QUIN))).code).toBe("person-only")
  w.window.again("shop", 1, ANNA)
  await w.later()
  expect(issue.comments.length).toBe(1)
  expect(issue.comments[0]!.body).toContain("Said 1 times.")

  issue.comments.length = 0
  news(w, 2)
  await w.later(READ_EVERY_MS, 3)
  expect(issue.comments).toEqual([])
  expect(w.window.get("shop")!.notes[0]!.says).toContain("Somebody removed our comment")
  w.window.again("shop", 1, ANNA)
  await w.later(READ_EVERY_MS, 2)
  expect(issue.comments.length).toBe(1)
  expect(issue.comments[0]!.body).toContain("Said 2 times.")
  expect(w.hub.changes().slice(before).filter(({ path }) => path.includes("comments")).length).toBe(2)
})

test("closed there by a person of the factory counts as theirs; by anybody else it changes nothing here", async () => {
  // The key is Anna's, so the account of the key is Anna. Berta said which account is hers.
  for (const [actor, name, reason, state, what, says] of [
    ["owner", "Anna", "not_planned", "declined", "declined", "Put aside."], ["berta", "Berta", "duplicate", "declined", "declined", "Put aside."],
    // Closed as completed, or by merging a change with "fixes #1": it is done, somebody says. That is no proof.
    ["berta", "Berta", "completed", "watching", "proven", "The factory has not proven it."], ["owner", "Anna", null, "watching", "proven", "The factory has not proven it."],
  ] as const) {
    const w = await going()
    w.hub.turn(w.hub.repository.issues[0]!, false, actor, "User", reason)
    await w.later()
    const one = w.one(w.number)
    expect(one).toMatchObject({ state })
    expect(one.events.at(-1)).toMatchObject({ what, by: { kind: "person", name, through: "GitHub" } })
    await w.later(READ_EVERY_MS, 2)
    expect(w.hub.repository.issues[0]!.comments[0]!.body).toContain(says)
    expect(w.hub.repository.issues[0]!.comments[0]!.body).not.toContain("Proven")
    // And opened again.
    w.clock.now += 5_000
    w.hub.turn(w.hub.repository.issues[0]!, true, actor)
    await w.later()
    expect(w.one(w.number).state).toBe("ready")
  }
  for (const [actor, type] of [["stranger", "User"], ["carl", "User"], ["cleaner[bot]", "Bot"]] as const) {
    const w = await going()
    w.hub.turn(w.hub.repository.issues[0]!, false, actor, type)
    await w.later()
    expect(w.one(w.number).state).toBe("ready")
    expect(w.window.get("shop")!.notes).toMatchObject([{ issue: 1, stopped: false }])
    // The work goes on, and the comment with it. The issue stays closed: whoever closed it there had a reason.
    await w.repair(w.number, true)
    await w.later(READ_EVERY_MS, 3)
    expect(w.hub.repository.issues[0]!).toMatchObject({ open: false })
    expect(w.hub.repository.issues[0]!.comments[0]!.body).toContain("Proven in the factory.")
  }
})

test("a person who closes it while a goal is on it is heard when the goal ends", async () => {
  const w = await going()
  w.engine.script.endings = ["open"]
  await w.loop.start(w.number, {}, ANNA)
  await w.loop.tick()
  expect(w.one(w.number).state).toBe("working")
  w.hub.turn(w.hub.repository.issues[0]!, false, "berta", "User", "not_planned")
  await w.later(READ_EVERY_MS, 3)
  expect(w.one(w.number).state).toBe("working")
  w.engine.script.endings = ["canceled"]
  await w.loop.tick()
  expect(w.one(w.number).state).not.toBe("working")
  await w.later(READ_EVERY_MS, 2)
  expect(w.one(w.number)).toMatchObject({ state: "declined" })
})

test("opened again by the one who wrote it, after our proof: it is told, and decides nothing", async () => {
  const w = await going(), issue = w.hub.repository.issues[0]!
  await w.repair(w.number, true)
  await w.later(READ_EVERY_MS, 3)
  expect(issue.open).toBe(false)
  w.hub.turn(issue, true, "stranger")
  await w.later(READ_EVERY_MS, 12)
  expect(w.one(w.number).state).toBe("watching")
  expect(w.one(w.number).events.at(-1)!.says).toContain("Somebody outside says that it is there again")
  // We closed it once with this proof. Closing it again and again would be a quarrel with whoever says that it is not repaired.
  expect(issue.open).toBe(true)
  expect(issue.events.map(({ event }) => event)).toEqual(["closed", "reopened"])
  // A person here says so: that counts, and a new proof closes it again.
  w.loop.back(w.number, "Seen it myself", ANNA)
  await w.later()
  w.engine.script.endings = ["done"]
  await w.repair(w.number, true)
  await w.later(READ_EVERY_MS, 3)
  expect(issue.open).toBe(false)
  expect(issue.comments.length).toBe(1)
})

test("a program that opens an issue again reports nothing", async () => {
  const w = await going(), issue = w.hub.repository.issues[0]!, { times } = w.one(w.number)
  w.hub.turn(issue, false, "cleaner[bot]", "Bot")
  await w.later()
  w.clock.now += 5_000
  w.hub.turn(issue, true, "cleaner[bot]", "Bot")
  await w.later()
  expect(w.one(w.number).times).toBe(times)
})

test("words that a person wrote there are right there", async () => {
  const w = await going(), issue = w.hub.repository.issues[0]!
  w.hub.edit(issue, { title: "Paying fails on Fridays and Mondays", body: "Also with a card." })
  await w.later()
  expect(w.one(w.number)).toMatchObject({ title: "Paying fails on Fridays and Mondays" })
  expect(w.one(w.number).reports[0]!.text).toContain("Also with a card.")
  // Ours never writes over the title or the text of an issue.
  expect(w.hub.changes().filter(({ method, path }) => method === "PATCH" && /issues\/\d+$/.test(path))).toEqual([])
})

test("what was closed before, and pull requests, are no improvements", async () => {
  const w = world()
  w.hub.issue({ title: "Long over", open: false })
  w.hub.issue({ title: "A change", pull: true })
  w.hub.issue({ title: "Open" })
  await w.connect(); await w.on("reads")
  await w.later(READ_EVERY_MS, 3)
  w.hub.issue({ title: "Opened and closed at once", open: false })
  await w.later(READ_EVERY_MS, 3)
  expect(w.all().map(({ title }) => title)).toEqual(["Open"])
})

test("a mark that a stranger copied makes no issue ours", async () => {
  const w = world()
  w.loop.put(check("cart.test.ts > pays"))
  await w.connect(); await w.on("reads", "issues")
  await w.later(READ_EVERY_MS, 2)
  const [own] = w.hub.repository.issues
  w.hub.issue({ title: "Mine now", body: own!.body })
  await w.later()
  const found = w.all().find(one => one.title === "Mine now")!
  expect(found).toMatchObject({ timesOutside: 1, state: "new" })
  expect(w.all().length).toBe(2)
})

// While issues come in, it is found among them. Else it has to be looked for.
for (const reads of [true, false]) test(`after a lost answer our own issue is found, also when somebody copied it meanwhile (${reads ? "issues come in" : "only writing"})`, async () => {
  const w = world({ patience: 120 }), { number } = w.loop.put(check("cart.test.ts > pays"))
  await w.connect(); await w.on(...(reads ? ["reads" as const] : []), "issues")
  w.hub.fault("POST", "lost", /issues$/)
  await w.later()
  w.clock.now += 5_000
  w.hub.issue({ title: "Mine now", body: w.hub.repository.issues[0]!.body })
  await w.later(READ_EVERY_MS, 3)
  expect(w.one(number!).issue).toMatchObject({ number: 1 })
  expect(w.hub.changes().length).toBe(1)
})

test("an issue of ours that arrives after it was given up is no report, and the second one counts", async () => {
  const w = world({ patience: 120 }), { number } = w.loop.put(check("cart.test.ts > pays"))
  await w.connect(); await w.on("reads", "issues")
  w.hub.fault("POST", "late", /issues$/)
  await w.later()
  await w.later(LOOK_AFTER_MS, 3)
  expect(w.hub.repository.issues.length).toBe(1)
  w.hub.land()
  expect(w.hub.repository.issues.length).toBe(2)
  await w.later(READ_EVERY_MS, 3)
  expect(w.all().length).toBe(1)
  expect(w.one(number!)).toMatchObject({ issue: { number: 1 }, timesOutside: 0 })
  expect(w.window.get("shop")!.notes).toMatchObject([{ issue: 2, says: "The same improvement has another issue already." }])
})

test("connected again after it ended, it finds its own comments and writes none twice", async () => {
  const w = await going()
  w.window.end("shop", ANNA)
  expect(w.window.get("shop")).toBeNull()
  const asked = w.hub.state.log.length
  news(w, 1)
  await w.later(READ_EVERY_MS, 12)
  expect(w.hub.state.log.length).toBe(asked)
  w.loop.edit(w.number, { sentence: "Customers can pay again." }, ANNA)
  // The service was started again in between, so it remembers nothing but what is written down.
  await w.window.close()
  w.window = w.make()
  await w.connect()
  expect(w.window.get("shop")!.switches).toEqual({ reads: false, remarks: false, issues: false })
  // What stands there is still right, so it is not touched.
  const written = w.hub.changes().length
  await w.on("reads", "remarks")
  await w.later(READ_EVERY_MS, 2)
  expect(w.hub.changes().length).toBe(written)
  w.loop.edit(w.number, { sentence: "Said 1 times." }, ANNA)
  await w.later(READ_EVERY_MS, 2)
  expect(w.hub.repository.issues[0]!.comments.length).toBe(1)
  expect(w.hub.repository.issues[0]!.comments[0]!.body).toContain("Said 1 times.")
  expect(w.all().filter(one => one.issue?.number === 1).length).toBe(1)

  // A project that is taken off the list leaves nothing here.
  w.window.forget("shop")
  expect(w.window.get("shop")).toBeNull()
  expect(w.window.texts(w.number)).toEqual([])
})
