// `check` and `config:show`: what the files say, and what the factory makes of it.

import { basename } from "node:path"
import type { Setting, Value } from "../../factory/src/contract"
import { flat, lineOf } from "../../factory/src/text"
import { type Context, type Outcome, whereOf } from "./context"
import { brief, count, originOf, parentOf, showProblems, summary } from "./show"
import { bold, dim, yellow } from "./terminal"
import { codes, Trouble } from "./trouble"

export async function check(context: Context): Promise<Outcome> {
  const { factory, terminal, args } = context, where = whereOf(context, args[0] ?? context.flags.factory), { state, problems, asked, asks } = await factory.resolve(where)
  terminal.say(`${bold(flat(asked?.name ?? basename(parentOf(where))))}  ${dim(flat(where.tree))}`)
  terminal.say()
  showProblems(terminal, problems)
  if (problems.length) terminal.say()

  const found = problems.some(problem => problem.what.endsWith("has no check")) ? await factory.look(parentOf(where)) : null
  const commands = found?.ok ? Object.entries(found.value.recipe?.checks ?? {}) : []
  if (commands.length) terminal.say(`The files of this project suggest these checks: ${commands.map(([name, command]) => `${name}: ${lineOf(command)}`).join(", ")}.`)
  terminal.say(summary(problems))
  if (state === "ready") terminal.say("The files are in order, and you agreed to what they say.")
  if (state === "waiting") terminal.say(`The files are in order. ${count(asks.length, "protected setting")} ${asks.length === 1 ? "waits" : "wait"} for the owner's yes: daychain trust.`)
  if (state === "refused") terminal.say("The files are valid, but Daychain cannot run this factory as it is. No work starts.")
  if (state === "broken") terminal.say("The files cannot be used until the errors are gone. No work starts from them.")
  return { code: state === "broken" || state === "refused" ? codes.failed : codes.done, data: { tree: where.tree, state, problems, waiting: asks } }
}

export async function show(context: Context): Promise<Outcome> {
  const { factory, terminal, args } = context, where = whereOf(context), resolution = await factory.resolve(where), { settings, state, problems } = resolution, key = args[0]
  if (!settings.length) {
    showProblems(terminal, problems)
    throw new Trouble("The factory cannot be shown, because its files cannot be read.", "Correct what is named above. daychain check lists everything.", codes.failed, context.flags.json ? problems : [])
  }
  // A part of the box can be named without its import: workers/coder.
  const matching = key === undefined ? settings : settings.filter(setting => [setting.key, setting.key.replace(/@[^/]+\//, "")].some(name => name === key || name.startsWith(`${key}.`) || name.startsWith(`${key}/`)))
  if (!matching.length) {
    const near = settings.filter(setting => setting.key.toLowerCase().includes(key!.toLowerCase())).slice(0, 5).map(setting => setting.key)
    throw new Trouble(`This factory has no setting ${JSON.stringify(key)}.`, near.length ? `Did you mean ${near.join(", ")}?` : "daychain config:show without a name lists all of them.", codes.usage)
  }
  if (matching.length === 1) one(context, matching[0]!)
  else all(context, matching)
  if (key === undefined) {
    terminal.say()
    terminal.say(`${count(matching.length, "setting")}. Name one to see all of it, for example daychain config:show ${matching[0]!.key}.`)
    if (matching.some(setting => !setting.followed)) terminal.say(dim('"not followed yet" means that it is read and checked, but the running factory does not use it.'))
  }
  return { data: { tree: where.tree, state, settings: matching, waiting: resolution.asks } }
}

const marks = ({ followed, waits }: Setting): string => `${followed ? "" : dim("  not followed yet")}${waits ? yellow("  waits for your yes") : ""}`

function all({ terminal }: Context, settings: Setting[]): void {
  let group = ""
  for (const setting of settings) {
    const head = setting.key.split(/[./]/)[0]!
    if (head !== group) { if (group) terminal.say(); group = head }
    const value = brief(/\/checks\//.test(setting.key) ? [setting.value] : setting.value).replace(/\s+/g, " "), short = value.length > 70 ? `${value.slice(0, 69).trimEnd()}…` : value
    const what = `${setting.key}  ${bold(short)}`, from = `${dim(originOf(setting.origin))}${marks(setting)}`
    // What does not fit in one line gets two, so that a value and its place are never read as one.
    if (Bun.stringWidth(`${what}  ${from}`) + 2 <= terminal.width()) terminal.say(`${what}  ${from}`)
    else { terminal.say(what); terminal.say(from, 6) }
  }
}

function one({ terminal }: Context, setting: Setting): void {
  const whole = (value: Value): string => (typeof value === "string" ? value : value !== null && typeof value === "object" ? Bun.YAML.stringify(value, null, 2) : brief(value))
  terminal.say(`${bold(setting.key)}${marks(setting)}`)
  terminal.say(whole(setting.value), 4)
  terminal.say(`From ${originOf(setting.origin)}.`)
  // The box says the same as the program itself. That is not worth a line.
  for (const { value, origin } of setting.under.filter(({ value, origin }, index, all) => origin.layer !== "daychain" || !Bun.deepEquals(value, all[index - 1]?.value))) {
    terminal.say(`It replaces what ${originOf(origin)} says:`)
    terminal.say(dim(whole(value)), 4)
  }
}
