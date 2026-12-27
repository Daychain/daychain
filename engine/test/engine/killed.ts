// Run by restart.test.ts as its own process: an engine that kills itself, with
// nothing said and nothing cleaned up, when it gets to one given point.

import { rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createEngine, type Engine } from "../../src/engine"
import { scriptedProvider } from "../../src/harness/scripted"
import { ANA, fastClock, folderDriver, GOOD, honestUser, play, profileFor, type Seat } from "./support"

const [dir = "", zero = "", point = ""] = process.argv.slice(2)
const home = join(dir, "computers"), clock = fastClock(Number(zero))
const die = (at: string): void => {
  if (at !== point) return
  writeFileSync(join(dir, "died"), at)
  process.kill(process.pid, "SIGKILL")
  // The signal can take a moment, and nothing more may happen in it.
  Bun.sleepSync(5000)
}
const during = (name: string, part: (seat: Seat) => unknown) => async (seat: Seat): Promise<any> => { const result = await part(seat); die(name); return result }
const leaseOf = (lease: string) => engine.read.leases().find(open => lease.endsWith(`-${open.id}`))

const engine: Engine = createEngine({
  profile: profileFor(join(dir, "repo")), state: join(dir, "state"), clock, random: () => 1, freeMb: () => 4096,
  driver: folderDriver(home, (command, lease) => { if (command[0] === "check" && command[1] === "all") die(leaseOf(lease)?.stage === "merge" ? "regate" : "gate") }),
  userTest: honestUser(home, () => die("usertest")),
  harnesses: [scriptedProvider(play({ plan: during("plan", GOOD.plan), tester: during("tests", GOOD.tester), coder: during("code", GOOD.coder), reviewer: during("review", GOOD.reviewer) }, () => engine), clock)],
})
await engine.start()
await engine.run({ kind: "goal.create", title: "Greet people", body: "The program greets and says goodbye to people by name.", budgetUsd: 20, origin: null }, ANA)
const end = Date.now() + 15_000
while (Date.now() < end && engine.read.goals()[0]!.state !== "done") await Bun.sleep(5)
rmSync(join(dir, "died"), { force: true })
await engine.stop()
process.exit(3)
