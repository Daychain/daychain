// Run by restart.test.ts as its own process: an engine that kills itself, with nothing said and nothing cleaned up, while somebody waits for an
// answer. The point says in which state.

import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { createEngine, type Engine } from "../../src/engine"
import { scriptedProvider } from "../../src/harness/scripted"
import { fastClock, folderDriver, GOOD, honestUser, play, profileFor } from "../engine/support"
import { crewWith, turnIn, untilAsked } from "./support"
import { deliveryFor } from "./restart"

const [dir = "", zero = "", point = ""] = process.argv.slice(2), clock = fastClock(Number(zero), 20), home = join(dir, "computers")
const die = (at: string): void => {
  if (at !== point) return
  writeFileSync(join(dir, "died"), at)
  process.kill(process.pid, "SIGKILL")
  Bun.sleepSync(5000)
}
const work = play({ async coder(seat) {
  if (seat.task !== "T1") return GOOD.coder(seat)
  if (point.startsWith("work")) {
    const turn = turnIn(await untilAsked(seat))!
    die("work-read")
    await seat.call("pass_on", { line: "a green button" })
    die("work-asked")
    if (point === "work-hold") await seat.call("hold", {})
    void seat.call("answer", { turn, text: "Nearly there." }).then(() => die("work-answered"))
    while (point === "work-hold") { await Bun.sleep(5); if (engine.read.holds().length) die("work-hold") }
    await Bun.sleep(3000)
  }
  // Whoever is free answers while this goes on.
  await Bun.sleep(3000)
  await GOOD.coder(seat)
} }, () => engine)
const engine: Engine = createEngine({
  profile: profileFor(join(dir, "repo")), state: join(dir, "state"), clock, random: () => 1, freeMb: () => 4096, driver: folderDriver(home), userTest: honestUser(home), crew: crewWith(),
  harnesses: [scriptedProvider(async actor => {
    if (actor.spec.attempt > 0) return work(actor)
    die("short-looking")
    await actor.call("pass_on", { line: "a green button" })
    die("short-asked")
    actor.say("From the record.")
    // The answer is written down a moment after this.
    void (async () => { for (;;) { if (engine.read.turns(0)[0]?.state === "answered") die("short-answered"); await Bun.sleep(1) } })()
  }, clock)],
})
await engine.start()
await engine.run({ kind: "goal.create", title: "Greet people", body: "The program greets and says goodbye to people by name.", budgetUsd: 20, origin: null }, "person:eva")
const end = Date.now() + 60_000, ready = (): boolean => engine.read.running().some(attempt => attempt.task === "T1" && attempt.role === "coder")
while (Date.now() < end && !ready()) await Bun.sleep(5)
const to = point.startsWith("work") || point === "waits" ? engine.read.running().find(attempt => attempt.task === "T1")!.seat : "tester-1"
const sent = engine.run({ kind: "turn.deliver", ...deliveryFor(to, clock.now()) }, "person:eva")
// Written down before anything else happens with it.
if (point === "waits") { while (!engine.read.turns(0).length) await Bun.sleep(0); die("waits") }
await sent
await Bun.sleep(60_000)
process.exit(3)
