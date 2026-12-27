// Runs the engine for one project of an approved factory, until it is stopped.
// Exit code 0: stopped in good order. 75: something was in the way that may pass, so try again. 78: something has to be put
// right first, so trying again is no use. 1: a fault nobody expected.

import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join, resolve as whole } from "node:path"
import { parseArgs } from "node:util"
import { resolve as readFactory } from "../../factory/src/index.ts"
import type { HarnessProvider } from "../src/contract.ts"
import type { Engine } from "../src/engine.ts"
import { LockedError } from "../src/git/lock.ts"
import { type Approved, asksPeople, CannotStart, type Host, openHost, programHelp } from "../src/host.ts"
import { InUseError } from "../src/serve.ts"
import { forTerminal } from "../src/validate/terminal.ts"

const usage = `Usage: bun engine/bin/engine.ts <folder with factory.yaml> [options]

  --project       which project of the factory, for example acme/shop. Needed when there is more than one
  --home          folder of Daychain on this machine (DAYCHAIN_HOME, or ~/.local/state/daychain/control)
  --state         folder of this engine alone (a folder below engines/ in the one above)
  --socket        where it answers (engine.sock in its own folder)
  --zone          time zone whose midnight starts a new day, for example Europe/Amsterdam
  --computers-mb  memory for all sealed computers of the pool together (part of what Docker has)
  --pool          engines with the same pool share that memory (all engines on this machine)

Set in the environment when it is needed:
${programHelp}`

const LOOK_MS = 5_000

const say = (text: string) => console.log(forTerminal(`${new Date().toISOString().slice(0, 19)}Z ${text}`))
const complain = (text: string) => console.error(forTerminal(text))

type Read = { factory: Approved; id: string } | { nothing: string }

/** The approved copy, as the factory gives it. What waits for a yes, or cannot be used, changes nothing about that. */
async function approved(tree: string, home: string): Promise<Read> {
  const { state, inForce, factory, problems } = await readFactory({ tree, home }), errors = problems.filter(({ level }) => level !== "warning").map(({ file, line, what, fix }) => `- ${[file, line].filter(Boolean).join(":")}${file ? ": " : ""}${what}. ${fix}`)
  if (inForce && factory.id) return { factory: inForce, id: factory.id }
  if (state === "waiting") return { nothing: "Nobody has said yes to this factory yet. See what it asks for with daychain check, and say yes with daychain trust." }
  if (state === "ready") return { nothing: "This factory was not taken into use on this machine yet. Do that with daychain trust." }
  return { nothing: `This factory cannot be used as it is:\n${errors.join("\n")}` }
}

/** `more` adds model programs, for tests and demonstrations. */
export async function main(args: string[], env: Record<string, string | undefined>, more?: (engine: () => Engine) => HarnessProvider[], extend?: { socket: string; token: string }): Promise<number> {
  const { values, positionals } = options(args), [folder] = positionals
  if (values.help) { console.log(usage); return 0 }
  if (folder === undefined || positionals.length > 1) throw new CannotStart(usage)
  const tree = whole(folder), home = whole(values.home ?? (env["DAYCHAIN_HOME"]?.trim() || join(homedir(), ".local/state/daychain/control")))
  if (!existsSync(join(tree, "factory.yaml"))) throw new CannotStart(`There is no factory.yaml in ${tree}. For a factory inside its project, give its folder .daychain.`)
  const computersMb = values["computers-mb"] === undefined ? undefined : Number(values["computers-mb"])
  if (computersMb !== undefined && !(Number.isInteger(computersMb) && computersMb >= 64)) throw new CannotStart("--computers-mb must be a whole number of megabytes, at least 64.")
  if (values.pool !== undefined && !/^[a-z0-9][a-z0-9-]{0,40}$/.test(values.pool)) throw new CannotStart("--pool must be a short name of small letters, digits and dashes.")
  if (values.zone !== undefined && !isZone(values.zone)) throw new CannotStart(`${values.zone} is not a time zone. Write it like Europe/Amsterdam.`)

  const ending = Promise.withResolvers<"stop">()
  let stopping = false
  // The first signal ends the work in good order. A second one ends it at once.
  const stop = () => { stopping = true; ending.resolve("stop") }
  process.once("SIGINT", stop).once("SIGTERM", stop)

  for (;;) {
    const read = await approved(tree, home)
    if ("nothing" in read) throw new CannotStart(read.nothing)
    const project = values.project ?? (read.factory.projects.length === 1 ? read.factory.projects[0]!.id : undefined), state = whole(values.state ?? join(home, "engines", placeOf(read.id, project ?? ""))), socket = whole(values.socket ?? join(state, "engine.sock"))
    const host = await openHost({ factory: read.factory, tree, project, home, state, socket, holds: join(home, "holds"), room: { computersMb, pool: values.pool }, zone: values.zone, env, ...(more ? { harnesses: more } : {}), ...(extend ? { extend } : {}) })
    const { profile } = read.factory.projects.find(({ id }) => id === host.project)!
    say(`The engine works on ${host.project} (${profile.repo}), on the branch ${profile.branch}. ${asksPeople(profile)}`)
    say(`It answers at ${socket}`)
    const { again, merged, leftovers } = host.recovered
    if (again.length) say(`It goes on with ${again.length} ${again.length === 1 ? "step that was" : "steps that were"} cut off.`)
    if (merged.length) say(`Merged before the stop and now on record: ${merged.map(({ task }) => task).join(", ")}.`)
    if (leftovers) say(`Old computers could not be removed: ${leftovers}`)
    if (stopping) { await host.stop(); return 0 }
    const why = await Promise.race([ending.promise, watch(host, () => approved(tree, home), () => stopping)])
    if (why === "stop") say("Stopping. Running steps are ended and go on at the next start.")
    await host.stop()
    if (why === "stop") { say("Stopped."); return 0 }
    say("Starting again with the changed factory.")
  }
}

/** Says what changed, and ends when the engine should start again: the factory is another one now, and no step runs any more. */
async function watch(host: Host, read: () => Promise<Read>, over: () => boolean): Promise<"again"> {
  let said = "", trouble = ""
  for (;;) {
    // The socket keeps the program going, and this wait alone does not.
    await new Promise(next => setTimeout(next, LOOK_MS).unref())
    if (over()) return new Promise(() => {})
    try {
      const now = await read(), other = "factory" in now && now.factory.digest !== host.digest
      host.hold("nothing" in now ? `No factory is approved any more. ${now.nothing}` : other ? "The factory was changed. Running steps end first, then work goes on with the new one." : null)
      if (other && host.engine.snapshot().working === 0) return "again"
      trouble = ""
    } catch (error) {
      // What was approved goes on. A state folder that cannot be read for a moment says nothing about it.
      const text = `The factory's files cannot be read: ${(error as Error).message}`
      if (text !== trouble) complain(trouble = text)
    }
    const { state, reason } = host.engine.snapshot(), line = `${state}${reason ? `: ${reason}` : ""}`
    if (line !== said) say(said = line)
  }
}

/** The same place at every start, also when the project moved on this machine, and a short one: the path of a socket may only have about 100 letters. */
const placeOf = (factory: string, project: string): string => `${project.split("/").at(-1)!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "project"}-${createHash("sha256").update(`${factory} ${project}`).digest("hex").slice(0, 8)}`

function isZone(zone: string): boolean { try { new Intl.DateTimeFormat("en", { timeZone: zone }); return !isAbsolute(zone) } catch { return false } }

function options(args: string[]) {
  const text = { type: "string" } as const
  try {
    return parseArgs({ args, allowPositionals: true, options: { project: text, home: text, state: text, socket: text, zone: text, "computers-mb": text, pool: text, help: { type: "boolean", short: "h" } } })
  } catch (error) { throw new CannotStart(`${(error as Error).message}\n\n${usage}`) }
}

export const exitCodeOf = (error: unknown): number => (error instanceof CannotStart ? 78 : error instanceof LockedError || error instanceof InUseError ? 75 : 1)

// Everything is on record by now. Whatever is still open, such as a line to a browser, would only keep a service from stopping.
if (import.meta.main) process.exit(await main(process.argv.slice(2), process.env).catch((error: Error) => { complain(error.message); return exitCodeOf(error) }))
