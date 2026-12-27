// What every command for an operation does: find the factory and the project, call, and say how it ended. A refusal is an answer and not a
// fault: it is said in the factory's own words, with the next step it names.

import { basename } from "node:path"
import { optionName, type Answer, type Ask, type Client, type ExitCode, type KnownFactory, type Options, type Problem, type WayContext } from "../../api/contract"
import { CallError } from "../../api/ends"
import { commandName, commandsAt, nameOf, nextTyped, operation, PUBLIC, target, type JsonSchema, type Name, type Output } from "../../api/operations"
import { NoAnswer } from "../../api/src/client"
import { closest } from "../../cli/src/slip"
import { dim } from "../../cli/src/terminal"
import { openConnections, type Desk } from "../src/connections"
import { rootOf } from "../src/files"
import { Trouble, usage } from "../src/trouble"
import { confirmHere } from "./confirm"
import { printData, printTrial, type Where } from "./print"
import { duration, takesOf } from "./input"
import { sent, type Message } from "./said"
import { waitFor } from "./wait"

type Job = Output<"jobs.get">
export type Outcome = { code?: ExitCode; data: Record<string, unknown> }
/** `at`: how a command has to name this factory. Null for the one that is used when none is named. */
export type Opened = { desk: Desk; factory: KnownFactory; client: Client; at?: string | null }

export const word = (c: WayContext, name: string): string | undefined => { const value = c.options[name]; return typeof value === "string" ? value : undefined }

/** Tests put another road here. Everything else opens the real one. */
export type Open = (c: WayContext, name: Name) => Promise<Opened>
let open: Open = async (c, name) => {
  const desk = openConnections({ env: c.env, surface: "command" }), factory = await desk.need(word(c, "at") ?? null, c.folder)
  const usual = await desk.find(null, c.folder)
  return { desk, factory, at: usual?.id === factory.id ? null : factory.name, client: PUBLIC.includes(name) ? await desk.bare(factory) : await desk.client(factory, null) }
}
export const useOpen = (other: Open): (() => void) => { const before = open; open = other; return () => { open = before } }
/** For what is printed: which factory and which project somebody had to name. Of an answer with only some fields nothing is told, because the rest is not there. */
export const whereOf = (c: WayContext, opened: Pick<Opened, "at">, name: Name): Where => ({ ...(word(c, "fields") === undefined ? { name } : {}), factory: opened.at ?? null, project: word(c, "project") ?? null, whole: c.options["whole"] === true })
export const openFor = (c: WayContext, name: Name): Promise<Opened> => open(c, name)

/** A factory that is silent is no fault of the command. Everything else is passed on. */
export function silent(error: unknown): Trouble | null {
  if (!(error instanceof NoAnswer)) return null
  const [first, ...rest] = error.message.split(" does not answer.")
  return new Trouble(`${first} does not answer.${rest.join("").replace(" Start it with daychain up.", "")}`, error.sent === "maybe" && error.key ? `See what became of it: daychain calls:get ${error.key}` : first === "The factory on this computer" ? "daychain up starts it." : "daychain factories:list shows how your factories are reached.", 5)
}
/** Runs `work` with an open line, closes it, and turns what goes wrong into words. */
export async function withFactory<T>(c: WayContext, name: Name, work: (opened: Opened) => Promise<T>): Promise<T> {
  let opened: Opened | null = null
  try { opened = await openFor(c, name); return await work(opened) } catch (error) {
    if (error instanceof CallError) throw troubleOf(error.problem, name, opened?.at)
    throw silent(error) ?? error
  } finally { opened?.client.close() }
}
export const troubleOf = (problem: Problem, name: Name | null = null, at: string | null = null): Trouble => new Trouble(problem.detail, nextOf(problem, name, at), codeOf(problem))
/** How a field of this operation is typed. Null for one that it does not have. */
function optionOf(name: Name, field: string): string | null {
  const it = operation(name), schema = it.in.properties?.[field]
  return !schema ? null : it.command.args.includes(field) ? `<${optionName(field)}>` : `--${optionName(field)} ${takesOf(field, schema)}`
}
/** What to do now, as somebody types it. A field that is wrong is an option here. */
export function nextOf(problem: Problem, name: Name | null, at: string | null = null): string {
  const field = problem.at?.split(/[.[]/)[0], how = name && field && problem.code === "wrong" ? optionOf(name, field) : null
  return commandsAt(`${how ? `Give it as ${how}. ` : ""}${nextTyped(problem.code, problem.next, name, problem.at)}`, at)
}
const codeOf = (problem: Problem): ExitCode => (problem.code === "wrong" ? 2 : problem.code === "engine-silent" ? 5 : 1)

/**
 * The project when nobody names one: the only one, or the one that is called like the folder of the repository. Never a guess: with several and
 * none that fits, the person says which.
 */
export async function projectHere(client: Client, folder: string): Promise<{ id: string } | { choices: string[] }> {
  const { items } = await client.call("projects.list", { limit: 200 }, { fields: ["items.*.id", "items.*.name"] })
  if (items.length === 1) return { id: items[0]!.id }
  const here = basename(rootOf(folder)).toLowerCase(), plain = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  const same = items.filter(item => item.id === here || plain(item.name ?? "") === plain(here))
  return same.length === 1 ? { id: same[0]!.id } : { choices: items.map(item => item.id) }
}
export async function projectOf(c: WayContext, client: Client): Promise<string> {
  const named = word(c, "project")
  if (named) return named
  const found = await projectHere(client, c.folder)
  if ("id" in found) return found.id
  throw usage(found.choices.length ? "Which project? This folder belongs to none of them." : "This factory has no project yet.", found.choices.length ? `Name one with --project: ${found.choices.slice(0, 20).join(", ")}.` : commandsAt('Make one with: daychain projects:create --name "Garden shop"', null))
}

/** A field that the answer does not have. Without a word about it, the answer would only look empty. */
function checkFields(name: Name, fields: readonly string[]): void {
  const it = operation(name), inside = (schema: JsonSchema): JsonSchema => { const s = target(schema); return s.anyOf ? inside(s.anyOf.find(part => target(part).type !== "null") ?? {}) : s.items && s.type === "array" ? inside(s.items) : s }
  const top = inside(it.out).properties ?? {}, items = top["items"] ? inside(top["items"]).properties ?? {} : {}
  for (const path of fields) {
    let known: Record<string, JsonSchema> | undefined = { ...items, ...top }
    for (const part of path.split(".")) {
      // Within a text or something without a shape nobody can say what is there.
      if (!known || part === "*" || /^\d+$/.test(part)) continue
      if (!Object.hasOwn(known, part)) { const names = Object.keys(known), near = closest(part, names); throw usage(`--fields: there is no field ${JSON.stringify(path)} in this answer.`, near ? `Did you mean ${near}? There are: ${names.join(", ")}.` : `There are: ${names.join(", ")}.`) }
      known = inside(known[part]!).properties
    }
  }
}
/** The options that go with a call. */
export function optionsOf(c: WayContext, name?: Name): Options {
  const fields = word(c, "fields")?.split(",").map(field => field.trim()).filter(Boolean), key = word(c, "key"), version = word(c, "if")
  if (name && fields?.length) checkFields(name, fields)
  if (key !== undefined && !/^[\x21-\x7e]{8,200}$/.test(key)) throw usage("A key has 8 to 200 characters without spaces.", "Leave it out and one is made.")
  return { ...(key ? { key } : {}), ...(version ? { if: version } : {}), ...(c.options["try"] ? { try: true } : {}), ...(fields?.length ? { fields } : {}) }
}

/** What a call began that goes on by itself: a job, a goal, or an answer that somebody has yet to give. */
export const begins = (name: Name): "job" | "goal" | "answer" | null => {
  const it = operation(name)
  if (it.takes === "long") return "job"
  if (name === "messages.post" || name === "messages.again") return "answer"
  return it.effect === "changes" && (name === "goals.create" || (nameOf(it.out) === null && it.out.properties?.goal && name.startsWith("work."))) ? "goal" : null
}
export const atMostOf = (c: WayContext): number | null => { const typed = word(c, "at-most"); return typed === undefined ? null : duration(typed, "--at-most") }

/** How long a command stays with something at a terminal that is mostly over in seconds. Whoever wants to stay to the end says --wait. */
const STAY_MS = 20_000
const sits = (c: WayContext): boolean => c.terminal.interactive && !c.flags.json

export async function callIt(c: WayContext, opened: Opened, name: Name, input: Record<string, unknown>, options = optionsOf(c, name)): Promise<Outcome> {
  const until = Date.now() + STAY_MS
  let answer = await opened.client.any(name, input, options), said = false
  // An engine that is just starting is there in a moment. Nothing was done yet, so asking again does nothing twice.
  while (answer.got === "problem" && answer.problem.code === "engine-silent" && answer.problem.retry && sits(c) && Date.now() + answer.problem.retry * 1_000 < until) {
    if (!said) { said = true; c.terminal.say(dim(`${answer.problem.detail} It is tried again until then.`)) }
    await Bun.sleep(answer.problem.retry * 1_000)
    answer = await opened.client.any(name, input, options)
  }
  return finish(c, opened, name, answer, typeof input.project === "string" ? input.project : undefined)
}

/** Stays with long work: to its end, or for as long as somebody at a terminal likes to look at it. Then it says how it ended, or how to come back. */
export async function followJob(c: WayContext, opened: Opened, job: Job, o: { project?: string; stay: boolean }): Promise<{ code: ExitCode; job: Job }> {
  const over = ({ state }: Job): boolean => !["waits", "running"].includes(state), quiet = { ...c, flags: { ...c.flags, json: true } }
  let code: ExitCode = 0
  if (!over(job) && (o.stay || sits(c))) {
    if (!c.flags.json) c.terminal.say(dim(job.says))
    const end = await waitFor(quiet, opened.client, { of: job.id, ...(o.project ? { project: o.project } : {}), until: "done" }, o.stay ? atMostOf(c) : STAY_MS, opened.at)
    if (o.stay) code = end.code
    job = await opened.client.call("jobs.get", { job: job.id })
  }
  if (!c.flags.json) printData(c.terminal, operation("jobs.get"), job, whereOf(c, opened, "jobs.get"))
  return { code: over(job) ? (job.state === "done" ? 0 : 1) : code, job }
}

export async function finish(c: WayContext, opened: Opened, name: Name, answer: Answer, project?: string): Promise<Outcome> {
  const { terminal } = c, where = { factory: opened.factory.name, ...(project ? { project } : {}) }, waits = c.options["wait"] === true && begins(name)
  switch (answer.got) {
    case "data": {
      if (!c.flags.json) printData(terminal, operation(name), answer.data, { ...whereOf(c, opened, name), waits: Boolean(waits) })
      const data = { ...where, data: answer.data, version: answer.version, mark: answer.mark }, thing = answer.data as { id?: string; goal?: string }
      const of = waits === "goal" ? thing.goal ?? thing.id : waits === "answer" ? thing.id : undefined
      if (!of) return { data }
      const end = await waitFor(c, opened.client, { of, ...(project ? { project } : {}) }, atMostOf(c), opened.at, waits === "answer" ? sent(answer.data as Message).join("\n") : "")
      if (waits === "answer" && end.code === 4 && !c.flags.json) terminal.say(commandsAt(`The answer is not there yet. This waits for it: daychain wait ${of}`, opened.at ?? null))
      return { code: end.code, data: { ...data, end: end.data } }
    }
    case "try":
      if (!c.flags.json) printTrial(terminal, answer.trial, whereOf(c, opened, name))
      return { code: answer.trial.possible ? 0 : 1, data: { ...where, trial: answer.trial } }
    case "job": {
      const { code, job } = await followJob(c, opened, answer.job, { ...(project ? { project } : {}), stay: Boolean(waits) })
      return { code, data: { ...where, job } }
    }
    case "ask": return needsPerson(c, opened, answer.ask)
    case "problem": {
      const { problem } = answer, again = problem.code === "signed-out" && opened.factory.place.kind !== "here" ? `daychain sign-in --at ${JSON.stringify(opened.factory.name)}` : nextOf(problem, name, opened.at)
      if (!c.flags.json) { terminal.complain(problem.detail); terminal.complain(again); if (problem.request && problem.code === "broken") terminal.complain(`Request ${problem.request}`) }
      return { code: codeOf(problem), data: { ...where, problem, error: { message: problem.detail, next: again } } }
    }
    default: throw new Error(`${commandName(name)} gives a ${answer.got}, and no command takes that.`)
  }
}

/** Somebody at a terminal can say yes at once. Otherwise the request stays, and its code is the last line. */
export async function needsPerson(c: WayContext, opened: Opened, ask: Ask): Promise<Outcome> {
  if (c.terminal.interactive && !c.flags.json) return confirmHere(c, opened, ask)
  if (!c.flags.json) {
    c.terminal.say("This needs a person's yes:")
    for (const line of ask.does) c.terminal.say(line, 4)
    if (ask.costs) c.terminal.say(`Costs: ${ask.costs}`, 4)
    for (const way of ask.ways) c.terminal.say(commandsAt(way, opened.at ?? null))
    c.terminal.say(ask.code)
  }
  return { code: 3, data: { factory: opened.factory.name, ask } }
}
