// The window on GitHub when things go wrong: answers that are lost, late, slow or nonsense, limits, keys with the wrong rights, a service that is killed.

import { afterAll, afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { MARK } from "../../../engine/src/publish/forge"
import type { Fault, StandIn } from "./github-stand-in"
import { check, dice } from "./helpers"
import { ANNA, DAY, HOUR, KEY, LOOK_AFTER_MS, READ_EVERY_MS, SECRET, finish, world, type World } from "./github-world"

afterEach(finish)

const folder = mkdtempSync(join(tmpdir(), "daychain-window-"))
afterAll(() => rmSync(folder, { recursive: true, force: true }))
const ours = (hub: StandIn) => hub.repository.issues.map(issue => issue.comments.filter(comment => comment.body.startsWith(MARK)).length)
const refusal = async (work: () => unknown): Promise<{ code: string; message: string; now?: any; at?: string; retry?: number }> => { try { await work() } catch (error) { return error as never } throw new Error("It was allowed.") }
/** One issue that came in and is understood, with all switches on, and nothing written yet. */
async function ready(o: Parameters<typeof world>[0] = {}): Promise<World & { number: number }> {
  const w = world(o)
  w.hub.issue({ title: "Paying fails on Fridays" })
  await w.connect(); await w.on("reads", "remarks", "issues")
  await w.later()
  const { number } = w.all()[0]!
  w.look(number)
  return Object.assign(w, { number })
}

for (const fault of ["lost", "broken", "half", "page", "empty-form", "never", "late", "slow"] as Fault[]) {
  test(`an answer that is "${fault}" never gives a second comment, issue or closing`, async () => {
    const w = await ready({ patience: 120 }), issue = w.hub.repository.issues[0]!
    const settle = async () => {
      // What was on its way arrives within the ten seconds that GitHub gives a request.
      w.clock.now += 9_000; w.hub.land()
      // Before a minute is over nothing is looked for and nothing is sent again.
      const sent = w.hub.changes().length
      await w.later(LOOK_AFTER_MS - 10_000)
      if (fault !== "slow") expect(w.hub.changes().length).toBe(sent)
      await w.later(READ_EVERY_MS, 4)
    }
    w.hub.fault("POST", fault, /comments/)
    await w.later(); await settle()
    expect(ours(w.hub)).toEqual([1])
    expect(issue.comments[0]!.body).toContain("Understood.")

    w.hub.fault("PATCH", fault, /comments/)
    w.loop.edit(w.number, { sentence: "Fridays work." }, ANNA)
    await w.later(); await settle()
    expect(ours(w.hub)).toEqual([1])
    expect(issue.comments[0]!.body).toContain("Fridays work.")

    await w.repair(w.number, true)
    w.hub.fault("PATCH", fault, /issues\/1$/)
    await w.later(); await settle()
    expect(issue.open).toBe(false)
    expect(issue.events.map(({ event }) => event)).toEqual(["closed"])

    w.hub.fault("POST", fault, /issues$/)
    const { number } = w.loop.put(check("cart.test.ts > pays"))
    await w.later(); await settle()
    expect(w.hub.repository.issues.length).toBe(2)
    expect(w.one(number!)).toMatchObject({ issue: { number: 2 }, timesOutside: 0 })
    expect(w.all().length).toBe(2)
    // Every try is kept, with what became of it.
    const states = [w.number, number!].flatMap(one => w.window.texts(one)).map(({ state }) => state)
    expect(states).not.toContain("sent")
    if (fault === "never") expect(states.filter(state => state === "never").length).toBe(4)
    expect(w.trouble).toEqual([])
  })
}

test("while nobody knows whether a comment arrived, only the others are written", async () => {
  const w = await ready({ patience: 120 })
  w.hub.issue({ title: "Another fault" })
  w.hub.fault("POST", "lost", /issues\/1\/comments/)
  await w.later()
  expect(ours(w.hub)).toEqual([1, 0])
  // After a lost answer all writing waits a minute.
  w.look(w.all().find(one => one.issue?.number === 2)!.number)
  await w.later(20_000)
  expect(ours(w.hub)).toEqual([1, 0])
  // Unless a person switches it off and on: then the others go, and the one that nobody knows of still waits.
  await w.window.turn("shop", "remarks", false, {}, ANNA)
  await w.on("remarks")
  await w.later(1_000)
  expect(ours(w.hub)).toEqual([1, 1])
  await w.later(READ_EVERY_MS, 3)
  expect(ours(w.hub)).toEqual([1, 1])
})

test("our own closing whose answer was lost is never taken for that of the person with the same account", async () => {
  const w = await ready({ patience: 120 })
  await w.later(READ_EVERY_MS, 2)
  await w.repair(w.number, true)
  w.hub.fault("PATCH", "lost", /issues\/1$/)
  await w.later(READ_EVERY_MS)
  expect(w.hub.repository.issues[0]!.open).toBe(false)
  // It comes back, and GitHub's message about our own closing makes us look before that closing is settled.
  w.loop.back(w.number, "It failed again", ANNA)
  const said = w.hub.message("issues", { action: "closed", issue: { number: 1 } }, SECRET)
  await w.later(11_000)
  await w.window.message("shop", said.headers, said.body)
  await w.later(1_000)
  expect(w.one(w.number).state).toBe("ready")
  await w.later(READ_EVERY_MS, 3)
  expect(w.one(w.number).state).toBe("ready")
  expect(w.one(w.number).events.filter(({ says }) => says.includes("on GitHub"))).toEqual([])
  expect(w.hub.repository.issues[0]!.open).toBe(true)
})

test("killed between sending and hearing the answer, it looks first and writes nothing twice", async () => {
  for (const fault of ["lost", "never"] as const) {
    const w = await ready({ patience: 120, file: join(folder, `${fault}.db`) })
    w.loop.put(check("cart.test.ts > pays"))
    w.hub.fault("POST", fault, /comments/)
    await w.later()
    w.restart()
    w.hub.fault("POST", fault, /issues$/)
    await w.later()
    w.restart()
    await w.later(READ_EVERY_MS, 4)
    w.restart()
    await w.later(READ_EVERY_MS, 4)
    expect(ours(w.hub)).toEqual([1, 0])
    expect(w.hub.repository.issues.length).toBe(2)
    expect(w.all().map(one => one.issue?.number).sort()).toEqual([1, 2])
  }
})

test("a limit is kept to the second, and nobody is told about it", async () => {
  const w = world()
  for (let i = 1; i <= 12; i++) w.hub.issue({ title: `Fault ${i}` })
  await w.connect(); await w.on("reads", "remarks")
  await w.later()
  for (const one of w.all()) w.look(one.number)
  // GitHub counts everything that the account does, also in other programs.
  w.hub.state.limits.changesInMinute = 3
  for (let i = 0; i < 40; i++) await w.later(30_000)
  expect(ours(w.hub)).toEqual(Array(12).fill(1))
  expect(w.hub.state.log.some(({ status }) => status === 403)).toBe(true)
  expect(w.hub.state.ignoredWait).toBe(0)

  // The limit of the hour. It says when it ends, and until then nothing is asked at all.
  w.hub.state.limits.hour = 1
  w.hub.edit(w.hub.repository.issues[0]!, { title: "Fault 1, still" })
  for (let i = 0; i < 90; i++) await w.later(30_000)
  expect(w.window.get("shop")!.trouble).toContain("GitHub asks to wait")
  expect(w.hub.state.ignoredWait).toBe(0)
  w.hub.state.limits.hour = 5_000
  await w.later(HOUR, 3)
  expect(w.one(w.all().find(one => one.issue!.number === 1)!.number).title).toBe("Fault 1, still")
  expect(w.window.get("shop")!.trouble).toBeNull()
  expect(w.hub.state.ignoredWait).toBe(0)
  expect(w.told).toEqual([])
})

test("never more than thirty texts in an hour, however much there is to say", async () => {
  const w = world(), many = 70
  for (let i = 1; i <= many; i++) w.hub.issue({ title: `Fault ${i}` })
  await w.connect(); await w.on("reads", "remarks", "issues")
  await w.later()
  for (const one of w.all()) w.look(one.number)
  for (let i = 0; i < 400; i++) await w.later(60_000)
  const sent = w.hub.changes().map(({ at }) => at)
  expect(ours(w.hub)).toEqual(Array(many).fill(1))
  for (const at of sent) expect(sent.filter(other => other >= at && other < at + HOUR).length).toBeLessThanOrEqual(30)
  // And a second between two of them, as GitHub asks for.
  for (let i = 1; i < sent.length; i++) expect(sent[i]! - sent[i - 1]!).toBeGreaterThanOrEqual(1_000)
  expect(w.window.get("shop")!.left.texts).toBeLessThanOrEqual(30)
}, 30_000)

test("nonsense while reading loses nothing, is tried again more and more rarely, and is told when it stays", async () => {
  const w = world({ patience: 120 })
  await w.connect(); await w.on("reads")
  for (const fault of ["half", "page", "empty-form", "broken", "never", "slow"] as Fault[]) {
    w.hub.issue({ title: `Seen in spite of ${fault}` })
    w.hub.fault("GET", fault, /issues/)
    await w.later()
    if (fault !== "slow") expect(w.window.get("shop")!.trouble).toMatch(/^Could not read what changed in the issues|^GitHub sent an answer/)
    await w.later(READ_EVERY_MS, 2)
    expect(w.all().some(one => one.title === `Seen in spite of ${fault}`)).toBe(true)
    expect(w.window.get("shop")!.trouble).toBeNull()
  }
  expect(w.told).toEqual([])

  const from = w.hub.state.log.length
  for (let i = 0; i < 100; i++) w.hub.fault("GET", "broken")
  for (let i = 0; i < 24 * 12; i++) await w.later()
  expect(w.hub.state.log.length - from).toBeLessThan(35)
  expect(w.told.length).toBeGreaterThan(0)
  expect(new Set(w.told.map(({ news, kind }) => `${news} ${kind}`))).toEqual(new Set(["github:shop:read trouble"]))
  w.hub.state.faults.length = 0
  await w.later(6 * HOUR, 2)
  expect(w.cleared).toContain("github:shop:read")
  expect(w.window.get("shop")!.trouble).toBeNull()
  expect(w.trouble).toEqual([])
})

test("a key with too few rights is found when it is given, one that loses them later is told once and tried rarely", async () => {
  const w = world(), key = w.hub.state.keys.get(KEY)!
  key.issues = "none"
  expect(await refusal(() => w.connect())).toMatchObject({ code: "refused" })
  key.issues = "read"
  await w.connect(); await w.on("reads")
  w.hub.issue({ title: "Paying fails" })
  await w.later()
  w.look(w.all()[0]!.number)
  // GitHub does not tell in advance whether a fine-grained key may write, so the first text finds it out.
  await w.on("remarks")
  await w.later(READ_EVERY_MS, 12)
  expect(ours(w.hub)).toEqual([0])
  expect(w.window.get("shop")!.trouble).toContain("Resource not accessible by personal access token")
  expect(w.told[0]).toMatchObject({ kind: "trouble", fix: "Give a key for garden/shop that may read and write issues, and nothing else." })
  expect(w.hub.changes().length).toBeLessThanOrEqual(2)
  // Reading goes on meanwhile.
  w.hub.issue({ title: "Another one" })
  await w.later()
  expect(w.all().length).toBe(2)
  key.issues = "write"
  await w.window.rekey("shop", { key: "github" }, ANNA)
  await w.later()
  expect(ours(w.hub)).toEqual([1, 0])
  expect(w.window.get("shop")!.trouble).toBeNull()
  expect(w.cleared).toContain("github:shop:write")

  // The key ends. It is not tried every five minutes, and what is said never holds the key.
  key.ended = true
  const from = w.hub.state.log.length
  await w.later(READ_EVERY_MS, 12 * 24)
  expect(w.hub.state.log.length - from).toBeLessThan(15)
  expect(JSON.stringify([w.told, w.window.get("shop"), w.trouble])).not.toContain(KEY)
  w.keys.set("newer", "github_pat_test_9876543210")
  w.hub.state.keys.set("github_pat_test_9876543210", { login: "owner", issues: "write" })
  await w.window.rekey("shop", { key: "newer" }, ANNA)
  w.hub.issue({ title: "A third one" })
  await w.later()
  expect(w.all().length).toBe(3)
  w.keys.clear()
  await w.later()
  expect(w.window.get("shop")!.trouble).toContain("there is no credential for GitHub")
})

test("a key that opens far more than it has to is refused, unless a person says so", async () => {
  const w = world()
  w.keys.set("classic", "ghp_classic"); w.hub.state.keys.set("ghp_classic", { login: "owner", issues: "write", scopes: "repo, workflow, admin:org" })
  const said = await refusal(() => w.window.connect("shop", { place: "garden/shop", key: "classic" }, ANNA))
  expect(said).toMatchObject({ code: "refused", at: "key" })
  expect(said.message).toContain("change the programs that GitHub runs for you")
  expect(w.window.get("shop")).toBeNull()
  const shown = await w.window.connect("shop", { place: "garden/shop", key: "classic", evenSo: true }, ANNA)
  expect(shown.tooMuch.length).toBe(3)
})

test("a key that may write but not close leaves the issue open, says it in the comment and does not try again", async () => {
  const w = await ready()
  Object.assign(w.hub.state.keys.get(KEY)!, { login: "helper", role: "read" })
  await w.repair(w.number, true)
  await w.later(READ_EVERY_MS, 12)
  const [issue] = w.hub.repository.issues
  expect(issue!.open).toBe(true)
  expect(issue!.comments.at(-1)!.body).toContain("Proven in the factory.")
  expect(w.hub.changes().filter(({ path }) => path.endsWith("/issues/1")).map(({ status }) => status)).toEqual([403])
  expect(w.window.get("shop")!.trouble).toBeNull()
})

test("no issue is left out while the list moves under the reading", async () => {
  const w = world(), many = 230
  for (let i = 1; i <= many; i++) { w.clock.now += 1_000; w.hub.issue({ title: `Fault ${i}`, pull: i % 10 === 0 }) }
  // The oldest ones changed last, so the order in which they were written says nothing about the order of the changes.
  for (const issue of w.hub.repository.issues.slice(0, 30)) { w.clock.now += 1_000; w.hub.edit(issue, {}) }
  await w.connect(); await w.on("reads")
  // Each time a part is read, issues from its beginning change and go to the end.
  let at = 0
  const next = w.hub.state.log.push.bind(w.hub.state.log)
  w.hub.state.log.push = (...lines) => { if (lines[0]!.path.includes("sort=updated") && at < 60) for (let i = 0; i < 20; i++) w.hub.edit(w.hub.repository.issues[at++]!, {}); return next(...lines) }
  await w.later(READ_EVERY_MS, 4)
  // Two hundred that came from outside can be open. The others wait here and are brought again when there is room.
  const shown = w.window.get("shop")!
  expect(shown.issues.known).toBe(207)
  expect(w.all().length + shown.issues.waiting).toBe(207)
  for (const one of w.all().slice(0, 40)) w.loop.decline(one.number, "Not now", ANNA)
  await w.later(DAY + READ_EVERY_MS)
  for (let i = 0; i < 6; i++) await w.later(DAY)
  expect(w.window.get("shop")!.issues.waiting).toBe(0)
  const seen = w.loop.list({ project: "shop", states: ["new", "declined", "quiet"], limit: 500 }).items.map(one => one.issue!.number)
  expect(new Set(seen).size).toBe(207)
}, 30_000)

// DAYCHAIN_STORMS=40 tries that many instead of three.
for (let seed = 1; seed <= Number(process.env.DAYCHAIN_STORMS ?? 3); seed++) test(`whatever goes wrong in whatever order, there is one comment and one issue for each thing (${seed})`, async () => {
  const next = dice(seed), pick = <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)]!
  const w = world({ patience: 80, file: join(folder, `storm-${seed}.db`) })
  await w.connect(); await w.on("reads", "remarks", "issues")
  const faults: Fault[] = ["lost", "broken", "never", "late", "half", "page", "empty-form", "slow"]
  for (let step = 0; step < 120; step++) {
    const all = w.all(), fresh = all.filter(({ state }) => state === "new"), one = all.length ? pick(all) : null, does = Math.floor(next() * 12)
    if (does < 2 && w.hub.repository.issues.length < 25) w.hub.issue({ title: `Outside ${step}` })
    else if (does === 2) w.loop.put(check(`t.ts > case ${Math.floor(next() * 12)}`))
    else if (does === 3 && one) w.loop.look(one.number, { sentence: `Better by ${step}.` }, ANNA)
    else if (does === 4 && one?.state === "ready") await w.repair(one.number, next() < 0.7)
    else if (does === 5) w.restart()
    else if (does === 6 && one && ["watching", "better"].includes(one.state)) w.loop.back(one.number, "Again", ANNA)
    else if (does > 9 && fresh.length) w.look(pick(fresh).number)
    else for (let i = 0; i < 2; i++) w.hub.fault(pick(["GET", "POST", "PATCH"]), pick(faults))
    await w.later(pick([1_000, 30_000, 61_000, READ_EVERY_MS]))
    w.hub.land()
  }
  w.hub.state.faults.length = 0
  await w.later(HOUR, 4)
  for (const one of w.all()) if (one.state === "new") w.look(one.number)
  await w.later(HOUR, 60)
  for (const count of ours(w.hub)) expect(count).toBeLessThanOrEqual(1)
  const marks = w.hub.repository.issues.map(issue => /daychain:improvement:\w+/.exec(issue.body ?? "")?.[0]).filter(Boolean)
  expect(new Set(marks).size).toBe(marks.length)
  // Everything arrived in the end: nothing is left to say, and what stands there is what was kept here.
  expect((await w.window.preview("shop", "remarks")).all).toBe(0)
  expect(w.hub.repository.issues.filter(issue => issue.author === "stranger").map(issue => issue.comments.length)).not.toContain(0)
  for (const issue of w.hub.repository.issues) for (const comment of issue.comments) expect(w.all().some(one => w.window.texts(one.number).some(text => text.text === comment.body && text.state === "there"))).toBe(true)
  expect(w.hub.state.ignoredWait).toBe(0)
  expect(w.trouble).toEqual([])
}, 60_000)
