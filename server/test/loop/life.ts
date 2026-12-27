// One factory from its first report to the end, as a program that can be killed. The world around it (reports that are sent until they are taken, a
// person, the engine, the clock) is in a file of its own and goes on where it was. Run by killed.test.ts:
//   bun life.ts <service.db> <world.db> <die at step, 0 is never>

import { Database } from "bun:sqlite"
import { openLoop, type Factory } from "../../src/loop"
import { check } from "./helpers"
import { ANNA, DAY, QUIN, START, standIn } from "./stand-in"

const [service, world, dieAt] = [process.argv[2]!, process.argv[3]!, Number(process.argv[4])]
let steps = 0
/** Dead at once, as when the power goes: nothing is closed and nothing is told. */
function step(): void { if (++steps === dieAt) { process.kill(process.pid, "SIGKILL"); for (;;) { /* It is over before this matters. */ } } }

const engine = standIn({ file: world, script: { endings: ["done", "partly", "partly", "done"], limits: { goalUsd: 4, dayUsd: 40, spentUsd: 0 }, has: version => version === "new", main: true } })
const around = new Database(world)
around.run("PRAGMA busy_timeout = 5000")
around.run("CREATE TABLE IF NOT EXISTS done(what TEXT PRIMARY KEY)")
around.run("CREATE TABLE IF NOT EXISTS clock(now INTEGER NOT NULL)")
if (!around.query("SELECT 1 FROM clock").get()) around.run("INSERT INTO clock VALUES(?)", [START])
let time = (around.query("SELECT now FROM clock").get() as { now: number }).now

// Killed before a step is written, at its end while nothing of it counts yet, and after it, and around everything that is asked of the engine.
const db = new Database(service, { create: true }), real = db.transaction.bind(db)
db.transaction = ((work: (...args: unknown[]) => unknown) => {
  const outer = !db.inTransaction, run = real((...args: unknown[]) => { const gave = work(...args); if (outer) step(); return gave })
  const now = (...args: unknown[]) => { if (outer) step(); const gave = run.immediate(...args); if (outer) step(); return gave }
  return Object.assign((...args: unknown[]) => now(...args), { immediate: now })
}) as unknown as typeof db.transaction
// And around each single line that is written, so that one that slipped out of its step is found.
const ask = db.query.bind(db)
db.query = ((sql: string) => {
  const line = ask(sql)
  if (!/^\s*(insert|update|delete)\b/i.test(sql)) return line
  const around = (does: "run" | "get" | "all") => (...args: never[]) => { step(); const gave = line[does](...args); step(); return gave }
  return { run: around("run"), get: around("get"), all: around("all") }
}) as unknown as typeof db.query
const factory = Object.fromEntries(Object.entries(engine.factory).map(([name, ask]) => [name, name === "start" || name === "tell"
  ? (...args: unknown[]) => { step(); const gave = (ask as (...args: unknown[]) => unknown)(...args); if (gave instanceof Promise) return gave.then(value => { step(); return value }); step(); return gave }
  : ask])) as unknown as Factory

const loop = openLoop({ db, factory, now: () => time, everyMs: null, trouble: (_project, line) => console.error(line) })
/** Something that somebody does once, and does again when they do not know whether it arrived. */
async function world_(what: string, act: () => unknown): Promise<void> {
  if (around.query("SELECT 1 FROM done WHERE what=?").get(what)) return
  await act()
  around.run("INSERT INTO done VALUES(?)", [what])
}
const days = (n: number, name: string) => world_(name, () => { const to = START + n * DAY; around.run("UPDATE clock SET now=?", [to]); time = to })
const sent = (delivery: string, ...given: Parameters<typeof check>) => world_(delivery, () => loop.put({ ...check(...given), delivery }))
/** Looks until a look changes nothing any more, however far the one before it was killed. */
const settled = (name: string) => world_(name, async () => { for (let last = -1, now = 0; last !== now;) { last = now; await loop.tick(); now = loop.changes({ after: 0, limit: 1_000 }).at(-1)?.id ?? 0 } })
/** A person who does not know whether the click arrived looks, and clicks only when it did not. */
const unless = (what: string, already: () => boolean, act: () => unknown) => world_(what, () => { if (!already()) act() })

await sent("d1", "pays", { severity: 3 }); await sent("d2", "prints"); await sent("d3", "prints"); await sent("d4", "prints on paper", { severity: 0 })
await unless("joined", () => loop.get(3)!.state === "joined", () => loop.join(3, 2, "Both are about printing", QUIN))
await unless("apart", () => loop.get(3)!.state !== "joined", () => loop.part(3, ANNA))
await unless("aside", () => loop.get(3)!.state === "declined", () => loop.decline(3, "Nobody prints on paper", ANNA))
await world_("on", () => loop.set("shop", "itself", ANNA))
await settled("first")
await days(3, "day 3")
await sent("d5", "pays", { severity: 3, version: "new", at: START + 3 * DAY })
await settled("second")
await world_("on again", () => loop.set("shop", "itself", ANNA))
await settled("third")
await days(4, "day 4")
await settled("merged")
await days(19, "day 19")
await settled("last")

// What must be the same however often it was killed.
const all = [1, 2, 3].map(number => loop.get(number)!)
console.log(JSON.stringify({
  steps, goals: engine.goals().map(({ pointer: _pointer, ...goal }) => goal), told: engine.told(), settings: loop.settings("shop"),
  list: all.map(({ changed: _changed, version: _version, events, ...one }) => ({ ...one, events: events.map(({ id: _id, ...event }) => event) })),
}))
db.close()
engine.close()
around.close()
