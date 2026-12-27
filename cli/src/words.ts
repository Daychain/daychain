// The words on the command line: which of them is the command, and what the options say.

import { parseArgs } from "node:util"
import { COMMAND_OPTIONS } from "../../api/contract"
import { type Command, type Option, shared } from "./commands"
import type { Called } from "./context"
import { closest } from "./slip"
import { type Trouble, usage } from "./trouble"

type Taking = Record<string, { takes?: string }>
/** These can stand in front of the command as well, so it has to be known there whether a value follows. */
const general = { ...COMMAND_OPTIONS, ...shared } as Taking
/** The words that are neither an option nor the value of one: in `daychain --at garden status` it is `status` alone. */
export const wordsOf = (words: string[], options: Taking = general): string[] => words.filter((word, index) => !word.startsWith("-") && !(words[index - 1]?.startsWith("--") && options[words[index - 1]!.slice(2)]?.takes))

export function readWords(command: Command, argv: string[]): Pick<Called, "args" | "options" | "flags"> {
  const called = command.short ?? command.name, options = { ...command.options, ...shared }, forHelp = `daychain help ${called} shows its options.`
  const kinds = Object.fromEntries(Object.entries<Option & { short?: string }>(options).map(([name, { takes, many, short }]) => [name, { type: takes ? "string" as const : "boolean" as const, ...(many ? { multiple: true } : {}), ...(short ? { short } : {}) }]))
  let parsed
  try { parsed = parseArgs({ args: argv, options: kinds, allowPositionals: true }) } catch (error) {
    const { code, message } = error as Error & { code?: string }, option = /'(?:-\w, )?(--?[\w-]+)/.exec(message)?.[1] ?? "This option"
    if (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") throw strange(called, option, options, forHelp)
    throw usage(/argument missing|ambiguous/.test(message) ? `${option} needs a value.` : `${option} takes no value.`, forHelp)
  }
  const { values, positionals } = parsed, args = positionals.slice(1), most = /\.{3}[>\]]$/.test(command.takes) ? Infinity : command.takes ? command.takes.split(" ").length : 0
  if (args.length > most) throw usage(`daychain ${called} does not take ${JSON.stringify(args[most])}.`, most ? `Write it as daychain ${called} ${command.takes}. A name with spaces needs quotes.` : options["project"] && args.length === 1 ? `If that is the project: daychain ${called} --project ${/^[\w.-]+$/.test(args[0]!) ? args[0] : JSON.stringify(args[0])}. ${forHelp}` : `Write it as daychain ${called}. ${forHelp}`)
  return { args, options: values as Called["options"], flags: { yes: values["yes"] === true, json: values["json"] === true, factory: values["factory"] as string | undefined } }
}
function strange(called: string, option: string, options: Record<string, Option>, forHelp: string): Trouble {
  const near = closest(option.replace(/^-+/, ""), Object.keys(options))
  return usage(`daychain ${called} has no option ${option}.`, near ? `Did you mean --${near}? ${forHelp}` : forHelp)
}
