// The engine of a project as the service starts it, on the factory that was approved, with models that play a part and computers that are folders. What
// each of them is told, and as which model, is written into seats.jsonl beside the record. So a test can see that a worker, a model, a skill or a limit
// that somebody made with a command is what the next agent works with. It costs nothing and needs no network.

import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { crewOf } from "../../../engine/src/host"
import { createEngine, type Engine } from "../../../engine/src/engine"
import { scriptedProvider } from "../../../engine/src/harness/scripted"
import { serve } from "../../../engine/src/serve"
import { systemClock } from "../../../engine/src/tools/clock"
import { finish, folderDriver, GOOD, honestUser, play, recipe } from "../../../engine/test/engine/support"
import { extendOver } from "../../../extend/src/line"
import { resolve } from "../../../factory/src/index"

const args = process.argv.slice(2), at = (name: string): string => args[args.indexOf(name) + 1]!, [tree = ""] = args, home = at("--home"), state = at("--state"), project = at("--project")
mkdirSync(state, { recursive: true, mode: 0o700 })
const approved = async () => (await resolve({ tree, home })).inForce, computers = join(state, "folders"), clock = systemClock()
let ending = false
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => { ending = true })
/** The first line has the keys, which nobody here needs, and the way to the services outside. */
const line = Promise.withResolvers<{ socket: string; token: string } | null>()
void (async () => {
  let text = ""
  const decoder = new TextDecoder()
  for await (const part of Bun.stdin.stream()) { text += decoder.decode(part, { stream: true }); if (text.includes("\n")) line.resolve((JSON.parse(text.slice(0, text.indexOf("\n"))) as { extend?: { socket: string; token: string } | null }).extend ?? null) }
  line.resolve(null); ending = true
})()
const outside = await line.promise
/**
 * The first coder that comes calls what a test wrote into calls.json, and what it heard is in heard.jsonl. When something waits for a person it ends, as
 * it was told to, and whoever comes next does the work.
 */
const coder: typeof GOOD.coder = async seat => {
  const wanted = join(state, "calls.json"), calls = existsSync(wanted) ? JSON.parse(readFileSync(wanted, "utf8")) as { name: string; args: object }[] : []
  rmSync(wanted, { force: true })
  let waits = false
  for (const call of calls) { const { text } = await seat.call("tool_call", call); waits ||= /wait/i.test(text); appendFileSync(join(state, "heard.jsonl"), `${JSON.stringify({ ...call, text })}\n`) }
  if (waits) await finish(seat, "I wait for the answer."); else await GOOD.coder(seat)
}

while (!ending) {
  const factory = await approved(), part = factory?.projects.find(({ id }) => id === project)
  if (!factory || !part?.path) { console.error("Nobody has said yes to this factory yet."); process.exit(78) }
  // How the product of the engine's own tests is checked. All that is about people, models, words and limits is as the files say it.
  const profile = { ...part.profile, repo: part.path, recipe, gate: "all", paths: { ...part.profile.paths, untested: part.untested }, budgets: { ...part.profile.budgets, goalUsd: factory.budgets.goalUsd } }
  const script = scriptedProvider(play({ coder }, () => engine), clock), user = honestUser(computers)
  const harnesses = [...new Set(Object.values(profile.roles).flat().map(({ harness }) => harness))].map(id => ({ ...script, id, start(spec: Parameters<typeof script.start>[0]) {
    appendFileSync(join(state, "seats.jsonl"), `${JSON.stringify({ role: engine.read.attempt(spec.attempt)!.role, pick: spec.pick, limits: spec.limits, system: spec.system, brief: spec.brief })}\n`)
    return script.start(spec)
  } }))
  const engine: Engine = createEngine({
    profile, state, clock, random: () => 1, freeMb: () => 4096, harnesses, driver: folderDriver(computers), userTest: user, startAt: "HEAD", crew: crewOf(factory), ...(outside ? { extend: (side: Parameters<NonNullable<Parameters<typeof createEngine>[0]["extend"]>>[0]) => extendOver(outside.socket, outside.token, { ...side, project }) } : {}), factory: { digest: factory.digest, tree: factory.tree === "separate" ? tree : null },
  })
  await engine.start()
  const served = await serve(engine, { socket: at("--socket"), clock })
  // By which version it works, so that a test can wait for the one that it made.
  writeFileSync(join(state, "works-by"), factory.digest)
  // As the real one does it: when the factory is another one, what runs ends first.
  while (!ending && !((await approved().catch(() => factory))?.digest !== factory.digest && engine.snapshot().working === 0)) await Bun.sleep(100)
  await served.stop(); await engine.stop()
}
process.exit(0)
