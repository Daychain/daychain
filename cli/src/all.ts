// Every command there is, from three places, and each of them typed once: this folder, the catalogue of operations of a running factory, and on
// a server the administrator's.

import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import type { WayCommand } from "../../api/contract"
import { commandName, isName, operation } from "../../api/operations"
import { sorted } from "./answer"
import { type Command, commands } from "./commands"
import { usage } from "./trouble"

/** What a program adds to the list, such as the commands of a server. It is only loaded when it is needed. */
export type More = () => Promise<Command[]>

/**
 * After `daychain up`: how a person gets into the app. Only the file of the token is named. The token signs in as an owner for as
 * long as it stands, and what a command prints is kept in logs and read over shoulders. The app and README.md say the same words.
 */
async function sayHowToSignIn({ terminal, env }: Parameters<Command["run"]>[0]): Promise<void> {
  const { stateFolder } = await import("../../integrations/src/service")
  const file = join(stateFolder(env), "desktop.token"), home = env["HOME"] || homedir()
  if (!existsSync(file)) return
  const short = file.startsWith(`${home}/`) ? `~${file.slice(home.length)}` : file
  terminal.say("To sign in, press “I have a link or a code” and paste the token of this computer. On a Mac, this copies it without showing it:")
  // Written as it is, however narrow the window is: a command that was broken into lines cannot be copied.
  terminal.stdout.write(`    pbcopy < ${/^[\w~./-]+$/.test(short) ? short : JSON.stringify(file)}\n`)
  terminal.say("Anywhere else, copy the one line in that file. Whoever has the token is an owner here.")
}

/** The commands of a running factory know less of a terminal than those of this folder, and name the factory with --at. */
const fromWay = ({ run, ...about }: WayCommand): Command => ({
  ...about,
  // The catalogue speaks of events.wait. Whoever types reads the name of the command.
  ...(about.more ? { more: about.more.replace(/\b[a-z]+\.[a-z][A-Za-z-]*\b/g, name => (isName(name) && operation(name).except.command === undefined ? `daychain ${operation(name).command.short ?? commandName(name)}` : name)) } : {}),
  running: true,
  async run(c) {
    if (c.flags.factory !== undefined) throw usage(`daychain ${about.short ?? about.name} works with a factory that runs, and --factory names a folder with files.`, `Name the factory with --at: daychain ${about.short ?? about.name} --at ${JSON.stringify(c.flags.factory)}`)
    const end = await run({ terminal: c.terminal, env: c.env, folder: c.cwd, args: c.args, flags: { yes: c.flags.yes, json: c.flags.json, plain: c.terminal.look.plain }, options: c.options })
    if (about.short === "up" && !c.flags.json && (end.data["data"] as { running?: boolean } | undefined)?.running) await sayHowToSignIn(c)
    return sorted(end)
  },
})

export async function everyCommand(more?: More): Promise<Command[]> {
  const { wayCommands } = await import("../../integrations/src/commands")
  return [...commands, ...(more ? await more() : []), ...wayCommands().map(fromWay)]
}

export const called = (list: Command[], typed: string): Command | undefined => list.find(({ name, short }) => name === typed || short === typed)
/** One command by its long or its short name. For one of this folder nothing else is loaded. */
export const findCommand = async (typed: string, more?: More): Promise<Command | undefined> => called(commands, typed) ?? called(await everyCommand(more), typed)
