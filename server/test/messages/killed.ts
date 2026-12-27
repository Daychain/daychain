// Runs a service in this process, does what the plan says and kills the process at one moment. Not a test: support.ts starts it.
//
//   at "before <word>"   the moment before a request that holds this word goes to an engine
//      "after <word>"    right after the engine answered it
//      "model"           when Quin's model begins
//      "move <n>"        in the middle of moving the n-th old talk with Quin
//      "never"           the plan runs to its end, and then the process is killed

import { Database } from "bun:sqlite"
import { stage } from "./support"

const [home, given] = process.argv.slice(2), plan = JSON.parse(given!) as { at: string; do: ([string, ...unknown[]])[] }, [when, word] = [plan.at.split(" ")[0]!, plan.at.split(" ").slice(1).join(" ")]
/** Nothing may run between the signal and the end: a service that has time to note an error was not cut off. */
const die = (): never => { console.log("killed here"); process.kill(process.pid, "SIGKILL"); for (;;); }
let armed = false
const real = globalThis.fetch
globalThis.fetch = (async (url: any, init: any) => {
  const hit = armed && init?.unix && typeof init.body === "string" && !String(url).endsWith("/play") && word && init.body.includes(word)
  if (hit && when === "before") die()
  const answer = await real(url, init)
  if (hit && when === "after") die()
  return answer
}) as typeof fetch

if (when === "move") {
  const { query } = Database.prototype
  let talks = 0
  Database.prototype.query = function (this: Database, sql: string) { if (sql.startsWith("INSERT INTO talk_thread(") && ++talks === Number(word)) die(); return query.call(this, sql) } as typeof query
}

const s = await stage({ home: home!, quin: async (actor, asked) => {
  if (armed && plan.at === "model") die()
  if (/^Can .* be green\?$/.test(asked.trim())) await actor.call("start_goal", { title: asked.trim(), text: asked.trim() })
  actor.say("I look after that.")
} })
armed = true
for (const [what, ...args] of plan.do) {
  if (what === "say") await s.say(...(args as Parameters<typeof s.say>))
  if (what === "play") await s.play(args[0] as object)
  if (what === "wait") await Bun.sleep(args[0] as number)
}
if (plan.at !== "never") { await Bun.sleep(8_000); console.log("It was never at that moment.") }
die()
