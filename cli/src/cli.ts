// From the words on the command line to an exit code.

import { homedir } from "node:os"
import { dirname } from "node:path"
import type { ReadStream, WriteStream } from "node:tty"
import { everyCommand, findCommand, type More } from "./all"
import { answerOf, type Answer } from "./answer"
import { type Command, shared } from "./commands"
import type { Env, Outcome } from "./context"
import { hear, saysOf, seenEnough } from "./output"
import { createTerminal, type Terminal } from "./terminal"
import { codes, ends, Trouble, usage } from "./trouble"
import { readWords, wordsOf } from "./words"

export type World = {
  env: Env; cwd: string; stdin: ReadStream; stdout: WriteStream; stderr: WriteStream
  /** Commands that this program has besides those of everybody. */
  more?: More
  /** The last of the answer did not arrive, and `run` had given its code already. */
  late?: (code: number) => void
}
const versionOf = async (): Promise<string> => (await import("../../factory/src/box")).version

export async function run(argv: string[], world: World): Promise<number> {
  const { env, cwd, stdin, stdout, stderr } = world
  // What comes after "--" is never an option. The rest is known before anything can go wrong, so that also a mistyped option is answered in the right form.
  const end = argv.indexOf("--"), given = end < 0 ? argv : argv.slice(0, end), has = (...names: string[]): boolean => names.some(name => given.includes(name))
  const json = has("--json"), plain = has("--plain") || env["TERM"] === "dumb" || Boolean(env["DAYCHAIN_PLAIN"])
  const colour = Boolean(stdout.isTTY) && !plain && !env["NO_COLOR"] && !has("--no-color")
  const terminal = createTerminal({ stdin, stdout, stderr }, { colour, plain }, Boolean(stdin.isTTY && stdout.isTTY) && !json)
  let ended = false
  const broken = hear({ stdout, stderr }, why => { if (seenEnough(why)) return; terminal.complain(saysOf(why)); if (ended) world.late?.(codes.failed) })
  // With --json the only thing on standard output is the answer.
  if (json) terminal.say = () => {}
  let name = wordsOf(given)[0] ?? ""
  const finish = (command: string, outcome: Outcome): number => {
    const answer: Answer = answerOf(command, outcome), why = broken()
    if (json && !why) stdout.write(`${JSON.stringify(answer)}\n`)
    ended = true
    return why && !seenEnough(why) && answer.ok ? codes.failed : answer.code
  }

  try {
    const [, ...after] = wordsOf(given), asksHelp = name === "help" || has("--help", "-h")
    if (!name && has("--version", "-v", "-V")) {
      const version = await versionOf(), { spec } = await import("../../factory/src/spec")
      terminal.say(`Daychain ${version}, for the Open Factory Spec ${spec}`)
      return finish("version", { data: { version, spec } })
    }
    if (name === "help" || (!name && asksHelp)) return finish("help", await helpFor(after, terminal, world))
    if (name === "list" && !asksHelp || !name) {
      const [stray] = name ? [] : given.filter(word => word !== "--" && !Object.keys(shared).some(option => word === `--${option}`))
      if (stray) throw usage(`Daychain does not know ${stray}.`, "daychain list shows every command.")
      return finish("list", await listFor(after, terminal, world))
    }
    const command = await findCommand(name, world.more)
    if (!command) throw (await import("./near")).unknown(await everything(world), name, after)
    name = command.name
    if (asksHelp) return finish("help", await helpFor([command.name], terminal, world))
    return finish(name, await command.run({ terminal, env, cwd, home: env["HOME"] ?? homedir(), every: () => everything(world), ...readWords(command, argv) }))
  } catch (error) {
    // Whatever went wrong after the answer had nowhere to go any more comes from that.
    const why = broken()
    if (why) { ended = true; return seenEnough(why) ? codes.unread : codes.failed }
    const { Stopped } = await import("./ask")
    if (error instanceof Stopped) {
      const said = error.message || "Stopped. Nothing was changed."
      if (!json) terminal.complain(`\n${said}`)
      return finish(name, { code: codes.stopped, data: null, error: { message: said, next: null } })
    }
    const trouble = error instanceof Trouble ? error : ofTheDisk(error as Error) ?? new Trouble(`Something went wrong inside Daychain: ${(error as Error).message}`, "This is a mistake in Daychain, not in your files. Run the command again with DAYCHAIN_DEBUG=1 and report what it shows.")
    if (trouble !== error && env["DAYCHAIN_DEBUG"]) terminal.complain((error as Error).stack ?? "")
    if (!json) {
      const [only, more] = trouble.problems, listed = more || only?.file, { showProblems, stop } = await import("./show")
      terminal.complain(only && !listed ? `${trouble.message} ${stop(only.what)}` : trouble.message)
      if (listed) showProblems(complaining(terminal), trouble.problems)
      if ((more || !listed) && trouble.next) terminal.complain(trouble.next)
    }
    return finish(name, { code: trouble.code, data: null, error: { message: trouble.message, next: trouble.next || null }, ...(trouble.problems.length ? { beside: { problems: trouble.problems } } : {}) })
  }
}
/** What a person can put right although it is not about Daychain. */
function ofTheDisk({ code, path }: Error & { code?: string; path?: string }): Trouble | null {
  const at = path ? ` in ${dirname(path)}` : ""
  if (code === "EACCES" || code === "EPERM") return new Trouble(`Daychain is not allowed to open ${path ?? "a file"}.`, "Give yourself the right to read and change it, or choose another folder.")
  if (code === "EROFS") return new Trouble(`Nothing can be written${at}: that disk is read-only.`, "Choose another folder.")
  return code === "ENOSPC" ? new Trouble("The disk is full.", "Make room and run the command again.") : null
}
const complaining = (terminal: Terminal): Terminal => ({ ...terminal, say: (text = "", indent) => terminal.complain(text, indent) })

// ── The list and the help ────────────────────────────────────────────────────

/** Two words that are no commands of their own, and are completed and corrected like them. */
const ALWAYS: Command[] = [["help", "Shows the help for a command, or finds one by what it does"], ["list", "Shows every command"]].map(([name, about]) => ({ name: name!, takes: "", about: about!, run: () => Promise.reject(new Error("Answered before.")) }))
const everything = async ({ more }: World): Promise<Command[]> => [...await everyCommand(more), ...ALWAYS]
const plainly = ({ run: _run, ...command }: Command): Omit<Command, "run"> => command

async function listFor([wanted]: string[], terminal: Terminal, { more }: World): Promise<Outcome> {
  const list = await everyCommand(more), version = await versionOf(), { group, groupOf, overview } = await import("./help"), of = wanted === undefined ? list : list.filter(command => groupOf(command) === wanted)
  if (wanted === undefined) overview(terminal, list, version)
  else if (!group(terminal, list, wanted)) throw usage(`There is no group ${JSON.stringify(wanted)}.`, `daychain list shows them all, and daychain help ${wanted} looks for commands about it.`)
  return { data: { version, commands: of.map(plainly), options: shared, exitCodes: Object.entries(codes).map(([name, code]) => ({ code, name, means: ends[name as keyof typeof codes] })) } }
}
/** For a command, for a group, or for whatever fits the words. */
async function helpFor(words: string[], terminal: Terminal, world: World): Promise<Outcome> {
  const [name] = words
  if (name === undefined) return listFor([], terminal, world)
  const command = words.length === 1 ? await findCommand(name, world.more) : undefined, { help, group, search, sayFound } = await import("./help")
  if (command) { help(terminal, command); return { data: plainly(command) } }
  const list = await everyCommand(world.more), of = words.length === 1 ? list.filter(it => it.name.startsWith(`${name}:`)) : []
  if (of.length) { group(terminal, list, name); return { data: { commands: of.map(plainly) } } }
  const found = search(list, words)
  if (!found.length) throw (await import("./near")).unknown(await everything(world), words.join(" "), [])
  sayFound(terminal, words, found)
  return { data: { commands: found.map(plainly) } }
}
