// Run by restart.test.ts as its own process: an engine that kills itself while colleagues talk.

import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { createEngine, type Engine } from "../../src/engine"
import { scriptedProvider } from "../../src/harness/scripted"
import { fastClock, folderDriver, honestUser, play, profileFor } from "../engine/support"
import { disagree, LOOKS } from "./between"
import { crewWith } from "./support"

const [dir = "", zero = "", point = ""] = process.argv.slice(2), clock = fastClock(Number(zero), 20), home = join(dir, "computers")
const { cast, short } = disagree(at => {
  if (at !== point) return
  writeFileSync(join(dir, "died"), at)
  process.kill(process.pid, "SIGKILL")
  Bun.sleepSync(5000)
})
const work = play(cast, () => engine)
const engine: Engine = createEngine({
  profile: profileFor(join(dir, "repo"), LOOKS), state: join(dir, "state"), clock, random: () => 1, freeMb: () => 4096, driver: folderDriver(home), userTest: honestUser(home), crew: crewWith(),
  harnesses: [scriptedProvider(actor => (actor.spec.attempt > 0 ? work(actor) : short(actor)), clock)],
})
await engine.start()
await engine.run({ kind: "goal.create", title: "Greet people", body: "The program greets and says goodbye to people by name.", budgetUsd: 20, origin: null }, "person:eva")
await Bun.sleep(90_000)
process.exit(3)
