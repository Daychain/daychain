import { expect, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createEngine, type Engine } from "../../src/engine"
import { scriptedProvider } from "../../src/harness/scripted"
import { bench } from "../git/helpers"
import { ANA, contentOf, fastClock, folderDriver, GOOD, honestUser, landedOn, play, profileFor, START, story, world } from "./support"

/** A git that ends the engine just before or just after a landing moves the branch. */
const GIT = (real: string, dir: string, when: "before" | "after"): string => `#!/bin/sh
land=
for part in "$@"; do case "$part" in "daychain: land"*) land=1 ;; esac; done
[ -z "$land" ] && exec "${real}" "$@"
${when === "after" ? `"${real}" "$@"` : ""}
echo "${when}" > "${dir}/died"
kill -9 $PPID
`

const POINTS = ["plan", "tests", "code", "gate", "review", "before", "after", "regate", "usertest"] as const

for (const point of POINTS) test(`killed at "${point}", it ends with one merge per task and nothing left running`, async () => {
  const at = bench(START), zero = Date.now(), home = join(at.dir, "computers"), bin = join(at.dir, "bin")
  let engine: Engine | null = null
  try {
    mkdirSync(bin)
    if (point === "before" || point === "after") { writeFileSync(join(bin, "git"), GIT(Bun.which("git")!, at.dir, point)); chmodSync(join(bin, "git"), 0o755) }
    const child = Bun.spawn([process.execPath, join(import.meta.dir, "killed.ts"), at.dir, String(zero), point], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, stdout: "ignore", stderr: "pipe" })
    const [errors] = await Promise.all([new Response(child.stderr).text(), child.exited])
    expect(errors).toBe("")
    expect(child.signalCode).toBe("SIGKILL")
    expect(readFileSync(join(at.dir, "died"), "utf8").trim()).toBe(point)

    const driver = folderDriver(home), clock = fastClock(zero), next: Engine = engine = createEngine({
      profile: profileFor(at.repo), state: join(at.dir, "state"), clock, random: () => 1, freeMb: () => 4096, driver, userTest: honestUser(home), harnesses: [scriptedProvider(play({}, () => next), clock)],
    })
    expect(engine.read.leases().length).toBeGreaterThan(0)
    const dead = engine.read.running().map(attempt => attempt.id)
    await engine.start()
    const end = Date.now() + 15_000
    while (engine.read.goals()[0]!.state !== "done") { if (Date.now() > end) throw new Error(story(engine)); await Bun.sleep(5) }

    const landed = landedOn(at)
    for (const task of ["T1", "T2"]) expect(landed.filter(commit => commit.task === task).map(commit => commit.subject)).toEqual([`${task}: tests`, expect.stringMatching(new RegExp(`^${task}: Teach`))])
    expect(landed).toHaveLength(4)
    for (const name of ["greet", "bye"]) expect(at.git("show", `agents:src/${name}.txt`)).toBe(contentOf(`src/${name}.txt`).trim())
    expect(engine.read.running()).toEqual([])
    expect(engine.read.leases()).toEqual([])
    // What was cut off is on record as cut off, and its money is not forgotten.
    for (const id of dead) expect(engine.read.attempt(id)).toMatchObject({ outcome: expect.not.stringMatching("running"), ended: expect.any(Number) })
    expect(driver.left()).toEqual([])
    expect(readdirSync(join(at.dir, "state", "work"))).toEqual([])
    expect((await engine.run({ kind: "pause" }, ANA)).ok).toBe(true)
  } finally {
    await engine?.stop()
    at.close()
  }
  expect(existsSync(at.dir)).toBe(false)
}, 40_000)

test("two engines cannot work on the same project, and the first is not disturbed", async () => {
  const at = bench(START), clock = fastClock(Date.now()), home = join(at.dir, "computers")
  const make = (name: string): Engine => { const engine: Engine = createEngine({ profile: profileFor(at.repo), state: join(at.dir, name), clock, random: () => 1, freeMb: () => 4096, driver: folderDriver(home), userTest: honestUser(home), harnesses: [scriptedProvider(play({}, () => engine), clock)] }); return engine }
  const first = make("one"), second = make("two")
  try {
    await first.start()
    await expect(second.start()).rejects.toThrow()
    expect((await first.run({ kind: "pause" }, ANA)).ok).toBe(true)
  } finally { await second.stop(); await first.stop(); at.close() }
}, 20_000)

test("a clean stop is no fault: the planner it interrupted starts again at once", async () => {
  let planned = 0
  const w = await world({ cast: { plan: seat => (planned++ ? GOOD.plan(seat) : new Promise((_, stop) => seat.signal.addEventListener("abort", () => stop(new Error("ended"))))) } }), goal = await w.goal()
  try {
    await w.until("the planner works", () => planned === 1)
    await w.engine.stop()
    await w.again()
    expect(w.engine.read.goal(goal)).toMatchObject({ held: null, heldTries: 0, tries: 0 })
    await w.until("it plans again", () => planned === 2, 5_000)
    expect(await w.ended(goal)).toBe("done")
  } finally { await w.close() }
}, 40_000)
