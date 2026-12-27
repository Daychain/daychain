// The list of commands and the help for one. There are far more than anybody reads, so what is used every day comes first, the rest by what it is
// about, and `daychain help <words>` finds one by what it does.

import { all, commandName, isBuilt, operation } from "../../api/operations"
import { findOperations } from "../../api/src/find"
import { type Command, type Option, sharedFor } from "./commands"
import { bold, dim, type Terminal } from "./terminal"

type Row = Omit<Command, "run">
export const groupOf = ({ name }: Pick<Row, "name">): string => (name.includes(":") ? name.split(":")[0]! : "")
/** Every command with a short name is a daily one. These come first, in this order. */
export const FIRST = ["status", "goal", "answer", ...(isBuilt(operation("messages.post")) ? ["message"] : []), "messages", "confirm", "wait", "follow", "up", "down"]

/** Commands of the catalogue that do in a running factory what one of this folder does with the files in front of you. Where all are shown, one name is enough. */
const SAME: Record<string, string> = { "imports:add": "import:add", "imports:update": "import:update", "imports:remove": "import:remove", "parts:eject": "eject", "parts:upgrade": "upgrade", "factory:doctor": "doctor", "approvals:give": "trust", "settings:list": "config:show" }
export const once = <T extends Pick<Row, "name">>(list: T[]): T[] => { const names = new Set(list.map(({ name }) => name)); return list.filter(({ name }) => !names.has(SAME[name] ?? "")) }

/** Two columns when there is room, and one below the other when there is not. */
function table(terminal: Terminal, rows: [name: string, about: string][]): void {
  if (!rows.length) return
  const wide = Math.max(...rows.map(([name]) => name.length)) + 2, beside = terminal.width() - wide >= 34
  for (const [name, about] of rows) {
    if (!beside || terminal.look.plain) { terminal.say(name, 4); terminal.say(dim(about), 6); continue }
    const [first = "", ...rest] = terminal.fold(about, 4 + wide)
    terminal.say(`${name.padEnd(wide)}${first.trim()}`, 4)
    for (const line of rest) terminal.say(line, 0)
  }
}
const optionRow = ([name, { takes, about, short }]: [string, Option & { short?: string }]): [string, string] => [`${short ? `-${short}, ` : ""}--${name}${takes ? ` ${takes}` : ""}`, about]
/** The first sentence. The rest of it is in the help for the command. */
const brief = (about: string): string => /^.*?[^.]\.(?= [A-Z])/s.exec(about)?.[0].slice(0, -1) ?? about
const row = ({ name, short, takes, about }: Row, how: "daily" | "whole"): [string, string] => [`${how === "daily" ? short ?? name : name}${takes ? ` ${takes}` : ""}`, how === "daily" ? brief(about) : `${brief(about)}${short ? `. Also: ${short}` : ""}`]

export const daily = (list: Row[]): Row[] => {
  const place = ({ name, short }: Row): number => { const at = FIRST.indexOf(short ?? name); return at < 0 ? FIRST.length : at }
  return list.filter(command => command.short || FIRST.includes(command.name)).sort((a, b) => place(a) - place(b))
}

/** Everything, short enough to read. */
export function overview(terminal: Terminal, whole: Row[], version: string): void {
  const list = once(whole), every = daily(list), own = list.filter(command => !groupOf(command) && !every.includes(command)), title = (text: string): void => { terminal.say(); terminal.say(bold(text)) }
  terminal.say(`${bold("Daychain")} ${version}`)
  terminal.say("Software factories for your projects, written in the Open Factory Spec.")
  title("Every day")
  table(terminal, every.map(command => row(command, "daily")))
  title("This computer and the project you are in")
  table(terminal, own.map(command => row(command, "whole")))
  title("Everything else, as <group>:<command>")
  table(terminal, [...new Set(list.map(groupOf).filter(Boolean))].map(group => [group, list.filter(command => groupOf(command) === group).map(({ name }) => name.slice(group.length + 1)).join(", ")]))
  terminal.say()
  terminal.say("daychain list <group> shows a group, daychain help <command> one command, and daychain help <words> finds one by what it does. New here? Go to your project and run daychain init.")
}

/** All commands of one group. False when there is no such group. */
export function group(terminal: Terminal, list: Row[], name: string): boolean {
  const of = list.filter(command => groupOf(command) === name)
  if (!of.length) return false
  terminal.say(bold(name))
  table(terminal, of.map(command => row(command, "whole")))
  terminal.say()
  terminal.say(`daychain help ${of[0]!.name} shows the options of one.`)
  return true
}

export function help(terminal: Terminal, command: Row): void {
  const { name, short, takes, about, more, options, examples } = command
  const line = (named: string): string => `daychain ${named}${takes ? ` ${takes}` : ""}${options ? " [options]" : ""}`
  terminal.say(`${bold(short ?? name)}  ${about}.`)
  if (more) terminal.say(more)
  terminal.say()
  terminal.say(line(short ?? name), 4)
  if (short) terminal.say(dim(`The same as daychain ${name}`), 4)
  for (const [title, given] of [["Options", options], ["For every command", sharedFor(command)]] as const) {
    if (!given || !Object.keys(given).length) continue
    terminal.say()
    terminal.say(bold(title))
    table(terminal, Object.entries(given).map(optionRow))
  }
  if (!examples) return
  terminal.say()
  terminal.say(bold(examples.length === 1 ? "Example" : "Examples"))
  for (const example of examples) terminal.say(example, 4)
}

/** What fits these words best. Operations are found as an agent finds them with `operations.find`, all others by the words they are described with. */
export function search<T extends Row>(list: T[], words: string[]): T[] {
  const looked = words.flatMap(word => word.toLowerCase().split(/[^a-z0-9]+/)).filter(word => word.length > 2), operations = new Map(all.map(([name]) => [commandName(name), name])), named = new Map(list.map(command => [command.name, command]))
  const found = findOperations(words.join(" "), { among: list.flatMap(({ name }) => operations.get(name) ?? []) }), best = found[0]?.score ?? 0
  const others = list.filter(({ name, about, more }) => !operations.has(name) && looked.length > 0 && looked.every(word => new RegExp(`\\b${word}`, "i").test(`${name} ${about} ${more ?? ""}`)))
  return once([...others, ...found.filter(({ score }) => score >= best / 2).slice(0, 8).map(({ name }) => named.get(commandName(name))!)])
}
export function sayFound(terminal: Terminal, words: string[], found: Row[]): void {
  terminal.say(`Commands about ${JSON.stringify(words.join(" "))}:`)
  table(terminal, found.map(command => row(command, "whole")))
}
