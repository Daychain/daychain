// A command for every operation, made from the catalogue: its name, its help, its options, and what it does. Operations that need more than one
// call or something of this computer are in by-hand.ts and only take their name and help from here.

import { BY_HAND, COMMAND_OPTIONS, optionName, type WayCommand, type WayContext } from "../../api/contract"
import { all, commandName, fault, isBuilt, operation, target, today, type Json, type Name, type Operation } from "../../api/operations"
import { usage } from "../src/trouble"
import { begins, callIt, finish, needsPerson, optionsOf, projectOf, withFactory, type Opened, type Outcome } from "./calls"
import { atTerminal } from "./confirm"
import { aboutOf, checkInput, inputFrom, kindOf, takesOf } from "./input"
import { askMissing } from "./missing"
import { printData } from "./print"

type Options = NonNullable<WayCommand["options"]>
const required = (it: Operation, field: string): boolean => Boolean(it.in.required?.includes(field))
/** Fields that the command fills in by itself when they are left out. */
const FILLED = ["project", "seen"]

export function optionsFor(name: Name): Options {
  const it = operation(name), options: Options = {}, began = begins(name), long = began !== null
  for (const [field, schema] of Object.entries(it.in.properties ?? {})) {
    if (it.command.args.includes(field) || field === "project") continue
    const option = optionName(field), kind = kindOf(schema), about = aboutOf(schema, required(it, field) && !FILLED.includes(field) && kind !== "secret")
    if (kind === "yes") { options[option] = { about }; options[`no-${option}`] = { about: "The opposite" }; continue }
    options[option] = { takes: takesOf(field, schema), ...(kind === "list" ? { many: true as const } : {}), about: field === "seen" ? `${about}. Left out, it is shown to you first` : about }
  }
  const { at, project, try: attempt, fields, whole, if: guard, key, wait, "at-most": atMost, input } = COMMAND_OPTIONS
  if (it.at === "computer") return options
  return {
    ...options, at, ...("project" in (it.in.properties ?? {}) && !it.command.args.includes("project") ? { project: required(it, "project") ? project : { takes: "<id>", about: "Only this project. Otherwise the whole factory" } } : {}),
    ...(it.effect === "changes" ? { try: attempt } : {}), ...(it.gives === "data" ? { fields, whole } : {}), ...(it.guard ? { if: guard } : {}), ...(it.repeat === "key" ? { key } : {}),
    ...(long ? { wait: began === "answer" ? { about: "Come back when the answer is there" } : wait, "at-most": { ...atMost, about: "With --wait: how long, for example 30m" } } : {}), ...(Object.keys(it.in.properties ?? {}).length ? { input } : {}), ...(it.gives === "file" ? { out: { takes: "<file>", about: "Where to write it. A file that is there is never replaced" } } : {}),
  }
}

/** The example of the catalogue as somebody would type it. */
export function exampleOf(name: Name): string {
  const it = operation(name), given = today(it.example) as Record<string, Json>, quote = (value: Json): string => { const text = typeof value === "string" ? value : JSON.stringify(value); return /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'` }
  const args = it.command.args.filter(field => field in given).map(field => quote(given[field]!)), options = Object.entries(given).flatMap(([field, value]) => {
    if (it.command.args.includes(field) || field === "project" || field === "seen") return []
    const kind = kindOf(it.in.properties![field]!), option = optionName(field)
    if (kind === "yes") return [value ? `--${option}` : `--no-${option}`]
    if (kind === "secret") return [`--${option} -`]
    if (kind === "time") return [`--${option} ${new Date(value as number).toISOString().slice(0, 10)}`]
    // A value that begins with a dash would be read as the next option.
    return (kind === "list" ? value as Json[] : [value]).map(one => `--${option}${String(one).startsWith("-") ? "=" : " "}${quote(one)}`)
  })
  return ["daychain", it.command.short ?? commandName(name), ...args, ...options].join(" ")
}

const about = (it: Operation): string => it.does.replace(/\.$/, "")
/** What somebody has to know before using it. */
function moreOf(name: Name): string | undefined {
  const it = operation(name), lines = [
    it.more, it.outside && `What leaves the factory: ${it.outside.replace(/\.?$/, ".")}`, it.final && `It cannot be taken back: ${it.final.replace(/\.?$/, ".")}`,
    it.undo && (it.undo in Object.fromEntries(all) ? `Taken back with daychain ${commandName(it.undo as Name)}.` : `Taken back: ${it.undo.replace(/\.?$/, ".")}`),
    it.person && `A person decides this${it.person.when ? ` when ${it.person.when}` : ""}: ${it.person.why.charAt(0).toLowerCase()}${it.person.why.slice(1).replace(/\.?$/, ".")}`,
  ].filter(Boolean)
  return lines.length ? lines.join(" ") : undefined
}

export function shell(name: Name): Omit<WayCommand, "run"> {
  const it = operation(name), more = moreOf(name)
  return {
    name: commandName(name), ...(it.command.short ? { short: it.command.short } : {}), takes: [...it.command.args, ...(it.command.also ? [it.command.also] : [])].map(field => (required(it, field) && kindOf(it.in.properties![field]!) !== "secret" ? `<${optionName(field)}>` : `[${optionName(field)}]`)).join(" "),
    about: about(it), ...(more ? { more } : {}), options: optionsFor(name), examples: [exampleOf(name)],
  }
}

/** What an owner says yes to for the whole factory calls it "digest" (server/ gives it so). Everything else calls it "seen". */
const digestIn = (out: Operation["out"]): "seen" | "digest" | null => (["seen", "digest"] as const).find(field => target(out).properties?.[field]) ?? null
/** The operation that shows what a yes is about: with a digest in its answer, and the longest address that this one begins with. */
export function shownBy(name: Name): Name | null {
  const path = operation(name).http?.path ?? ""
  const [best] = all.filter(([, it]) => it.http?.method === "GET" && it.gives === "data" && (path === it.http.path || path.startsWith(`${it.http.path}/`)) && digestIn(it.out)).sort((a, b) => b[1].http!.path.length - a[1].http!.path.length)
  return best?.[0] ?? null
}

/**
 * A yes belongs to what somebody saw. At a terminal the command shows it and asks. Without one, the digest has to come from the program that
 * did the showing, because filling it in here would make it mean nothing.
 */
async function lookFirst(c: WayContext, { client, ...opened }: Opened, name: Name, input: Record<string, unknown>): Promise<boolean> {
  if (input["seen"] !== undefined) return true
  const by = shownBy(name), field = operation(name).command.args[0], how = by ? `daychain ${commandName(by)}${field ? ` ${String(input[field] ?? `<${field}>`)}` : ""} --json` : `daychain ${commandName(name.replace(/\..*/, ".list") as Name)} --json`
  if (!c.terminal.interactive || c.flags.json) throw usage("--seen is missing.", `It is the field "${(by && digestIn(operation(by).out)) ?? "seen"}" of what you looked at: ${how}`)
  let found: Record<string, unknown> | undefined
  if (by) found = await client.call(by, Object.fromEntries(Object.keys(operation(by).in.properties ?? {}).flatMap(key => (input[key] === undefined ? [] : [[key, input[key]]]))) as never) as Record<string, unknown>
  else found = (await client.call(name.replace(/\..*/, ".list") as "proposals.list", { limit: 200 })).items.find(item => item.id === input[field!])
  if (!found) throw usage(`There is no ${field} ${JSON.stringify(input[field!])}.`, how)
  const seen = found["seen"] ?? found["digest"], asks = await needsWord(client, name, { ...input, seen })
  // The request for the word has every sentence of it. Twice the same list is read by nobody.
  if (!asks || !REPEATED.includes(name)) { printData(c.terminal, by ? operation(by) : { out: operation(name).out }, found, { factory: opened.at ?? null }); c.terminal.say() }
  const wants = asks || await pick(name, found, input)
  if (wants) input["seen"] = seen
  return wants
}
const REPEATED: readonly Name[] = ["approvals.give"]
/** Whether the factory asks for a person's word before it does this. Then that word is the yes, and nobody is asked twice. */
export async function needsWord(client: Opened["client"], name: Name, input: Record<string, unknown>): Promise<boolean> {
  if (fault(operation(name).in, input)) return false
  const answer = await client.any(name, input, { try: true })
  return answer.got === "try" && answer.trial.possible && answer.trial.asks && answer.trial.checked !== false
}

type Choice = { id: string; label: string }
/** 'no', 'No "because …"' and 'no, because …': one of the options, and with it whatever else was said. Words of their own stay whole. */
export function answerIn(options: readonly Choice[], typed: readonly string[]): { option?: string; text?: string } {
  const [first = "", ...more] = typed.map(text => text.trim()).filter(Boolean), bare = (text: string): string => text.trim().replace(/^(["'“])(.*)(["'”])$/s, "$2").trim()
  const named = (text: string): Choice | undefined => options.find(({ id, label }) => [id, label].some(name => name.toLowerCase() === bare(text).toLowerCase()))
  const whole = named([first, ...more].join(" "))
  if (whole) return { option: whole.id }
  const alone = named(first)
  if (alone && more.length) return { option: alone.id, text: bare(more.join(" ")) }
  // In one piece only where a sign or a reason follows: "No fish on Mondays" is an answer of its own.
  const cut = /^([^\s,.:;]+)(?:\s*[,.:;]\s*|\s+(?=["'“]|because\b))(.+)$/is.exec(first), option = cut && !more.length ? named(cut[1]!) : undefined
  return option ? { option: option.id, text: bare(cut![2]!) } : { text: [first, ...more].join(" ") }
}
/** The last word before it is sent. For a question without an answer yet, the answer itself. */
async function pick(name: Name, found: Record<string, unknown>, input: Record<string, unknown>): Promise<boolean> {
  const options = Array.isArray(found["options"]) ? found["options"] as Choice[] : [], answers = "option" in (operation(name).in.properties ?? {}), open = answers && input["option"] === undefined && input["text"] === undefined
  return atTerminal("This", "Name what you saw with --seen.", async typed => {
    if (open) {
      const answer = (await typed.line(options.length ? `  Your answer, one of ${options.map(option => option.id).join(", ")}, or in your own words: ` : "  Your answer: "))?.trim()
      if (!answer) return false
      Object.assign(input, answerIn(options, [answer]))
      return true
    }
    const chosen = options.find(({ id }) => id === input["option"]), text = typeof input["text"] === "string" ? JSON.stringify(input["text"]) : null
    const answer = await typed.line(answers ? `  You answer ${[JSON.stringify(chosen?.label ?? input["option"] ?? ""), text && `with the words ${text}`].filter(part => part && part !== '""').join(", ")}. Send it? y/N: ` : `  ${about(operation(name))}? y/N: `)
    return /^y(es)?$/i.test(answer?.trim() ?? "")
  })
}

/** Everything between the words of the command and the call. */
export async function prepare(c: WayContext, opened: Opened, name: Name): Promise<Record<string, unknown> | null> {
  const it = operation(name), fields = it.in.properties ?? {}, input = await inputFrom(it, c)
  if ("project" in fields && !it.command.args.includes("project") && input["project"] === undefined) {
    const named = c.options["project"]
    if (typeof named === "string") input["project"] = named
    else if (required(it, "project")) input["project"] = await projectOf(c, opened.client)
  }
  for (const [field, schema] of Object.entries(fields)) if (kindOf(schema) === "secret" && required(it, field) && input[field] === undefined) {
    input[field] = await atTerminal(`${it.command.args.includes(field) ? `<${optionName(field)}>` : `--${optionName(field)}`}`, `Give it as @file, or - for standard input.`, async typed => (await typed.line(`  ${(schema.description ?? field).replace(/\.$/, "")} (not shown): `, { hidden: true })) ?? "")
  }
  await askMissing(c, opened.client, name, input, FILLED)
  if ("seen" in fields && required(it, "seen") && !(await lookFirst(c, opened, name, input))) return null
  checkInput(it, input, commandName(name))
  return input
}

export function commandOf(name: Name): WayCommand {
  const it = operation(name)
  return {
    ...shell(name),
    run: c => withFactory(c, name, async opened => {
      const input = await prepare(c, opened, name)
      if (!input) { c.terminal.say("Nothing was sent."); return { code: 1, data: { factory: opened.factory.name, sent: false } } }
      if (it.gives === "file" && !c.options["try"]) return saveFile(c, opened, name, input)
      return callIt(c, opened, name, input)
    }),
  }
}

/** Bytes go to a file, or on to the next program. Never onto a screen. */
export async function saveFile(c: WayContext, opened: Opened, name: Name, input: Record<string, unknown>): Promise<Outcome> {
  const { writeStream } = await import("./files"), out = typeof c.options["out"] === "string" ? c.options["out"] : null
  if (!out && (c.terminal.stdout.isTTY || c.flags.json)) throw usage("This is a file and not a text.", `Say where it goes: daychain ${commandName(name)} … --out <file>`)
  const answer = await opened.client.any(name, input, optionsOf(c, name))
  if (answer.got === "ask") return needsPerson(c, opened, answer.ask)
  if (answer.got !== "file") return finish(c, opened, name, answer)
  const written = await writeStream(answer, out === null ? null : { folder: c.folder, file: out }, c.terminal.stdout)
  if (out && !c.flags.json) c.terminal.say(`${written.file} (${written.bytes.toLocaleString("en")} bytes)`)
  return { data: { factory: opened.factory.name, fields: answer.fields, ...written } }
}

const byHand = new Set<Name>(BY_HAND)
/** All that need nothing written by hand. */
export const madeCommands = (built: (it: Operation) => boolean = isBuilt): [Name, WayCommand][] => all.filter(([name, it]) => built(it) && it.at === "service" && !byHand.has(name) && it.except.command === undefined).map(([name]) => [name, commandOf(name)])
