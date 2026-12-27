// Makes `daychain` known in the terminals of this person, and takes that back: a link to this program in a folder where their terminals look for
// commands. When there is no such folder of their own, one is made, and a line in the settings of their shell names it. Nothing needs an
// administrator, and what somebody else put there stays.

import { accessSync, constants, existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync } from "node:fs"
import { basename, delimiter, dirname, join, resolve } from "node:path"
import { commandPath } from "../../integrations/src/connect"
import { readSettings, writeSettings } from "../../integrations/src/connect/files"
import { createQuestions, Stopped } from "./ask"
import { onlyShown } from "./change"
import type { Called, Outcome } from "./context"
import { dim } from "./terminal"
import { codes, Trouble } from "./trouble"

const NAME = "daychain"
const NOTE = "# Written by daychain path:add. daychain path:remove takes these two lines out."

/** The last two belong to everybody on this computer. Whoever runs with another home, as a trial or a test does, stays inside that home. */
const foldersOf = (home: string): string[] => [join(home, ".local/bin"), join(home, "bin"), ...(same(ownHome(), home) ? ["/opt/homebrew/bin", "/usr/local/bin"] : [])]
/** What the system says, because $HOME is only what somebody set, and os.userInfo() repeats that in Bun. */
const ownHome = (): string => Bun.spawnSync(["/bin/sh", "-c", 'eval "echo ~$(id -un)"'], { stdin: "ignore", stderr: "ignore", timeout: 5_000 }).stdout.toString().trim() || "/"
const same = (one: string, other: string): boolean => { try { return realpathSync(one) === realpathSync(other) } catch { return false } }
const mayWrite = (folder: string): boolean => { try { accessSync(folder, constants.W_OK); return statSync(folder).isDirectory() } catch { return false } }

/** Where the terminals of this person look. The app starts this without a terminal, and then only their shell knows. Their settings can hang, and
 * such a shell takes no notice of a polite end. */
function searched({ env }: Called): string[] {
  const shell = env["SHELL"], asked = env["TERM"] || !shell ? null : Bun.spawnSync([shell, "-ilc", `printf '\\n%s' "$PATH"`], { env: env as Record<string, string>, stdin: "ignore", stderr: "ignore", timeout: 5_000, killSignal: "SIGKILL" }).stdout.toString().split("\n").at(-1)
  return (asked || env["PATH"] || "").split(delimiter).filter(Boolean)
}

/** The file that every new terminal reads, and the line that names a folder in it. Null for a shell that is not known here. */
function settingsOf({ env, home }: Called, folder: string): { file: string; line: string } | null {
  const shell = basename(env["SHELL"] ?? ""), short = folder.startsWith(`${home}/`) ? `$HOME${folder.slice(home.length)}` : folder, line = `export PATH="${short}:$PATH"`
  if (shell === "zsh") return { file: join(env["ZDOTDIR"] || home, ".zshrc"), line }
  // A new terminal on a Mac reads the first of these that is there, and on Linux .bashrc.
  if (shell === "bash") return { file: process.platform === "darwin" ? [".bash_profile", ".bash_login", ".profile"].map(name => join(home, name)).find(existsSync) ?? join(home, ".bash_profile") : join(home, ".bashrc"), line }
  return shell === "fish" ? { file: join(env["XDG_CONFIG_HOME"] || join(home, ".config"), "fish/conf.d/daychain.fish"), line: `fish_add_path -g "${short}"` } : null
}

/** What stands at this place: nothing, a link to a program of ours, or something that is not ours to touch. */
function there(link: string): { is: "nothing" } | { is: "ours"; to: string } | { is: "other" } {
  let found
  try { found = lstatSync(link) } catch { return { is: "nothing" } }
  if (!found.isSymbolicLink()) return { is: "other" }
  const to = resolve(dirname(link), readlinkSync(link))
  return [NAME, `${NAME}d`].includes(basename(to)) ? { is: "ours", to } : { is: "other" }
}

/** This program, at the place where it will be tomorrow. */
function programOf({ env }: Called): string {
  const file = realpathSync(commandPath(env))
  // A Mac runs an app that was just downloaded from a hidden copy, and a disk image is gone after the next start.
  if (file.includes("/AppTranslocation/") || (file.startsWith("/Volumes/") && !mayWrite(dirname(file)))) throw new Trouble("Daychain does not have its own place on this computer yet.", "Move Daychain into the Applications folder, open it there, and do this again.")
  return file
}

async function agreed(c: Called): Promise<boolean> {
  if (c.flags.yes) return true
  if (c.flags.json) return false
  if (!c.terminal.interactive) throw new Trouble("Nothing was changed, because nobody is here to say yes.", "Look at the list above and run the same command with --yes.", codes.needsYes)
  const questions = createQuestions(c.terminal)
  try { if ((await questions.pick({ title: "Do this?", choices: [{ label: "Yes", value: true }, { label: "No, leave everything as it is", value: false }] })) !== true) throw new Stopped() } finally { questions.close() }
  return true
}

export async function addPath(c: Called): Promise<Outcome> {
  const { terminal, home } = c, program = programOf(c), looked = searched(c), folders = foldersOf(home), own = folders[0]!
  const folder = folders.find(at => looked.includes(at) && (mayWrite(at) || (at.startsWith(`${home}/`) && !existsSync(at)))) ?? own, link = join(folder, NAME), found = there(link)
  if (found.is === "other") throw new Trouble(`There is another daychain at ${link}, and Daychain did not put it there.`, "Nothing was changed. Look at that file, move it away, and run the command again.")
  const linked = found.is === "ours" && same(link, program), settings = looked.includes(folder) ? null : settingsOf(c, folder), before = settings && readSettings(settings.file), lines = settings && `${NOTE}\n${settings.line}\n`, written = !lines || Boolean(before?.includes(lines))
  const data = { link, program, settings: settings && { file: settings.file, line: settings.line }, first: Bun.which(NAME, { PATH: looked.join(delimiter) }) }
  if (linked && written) {
    terminal.say(`${link} leads to this program already.${settings ? " Open a new terminal to use it." : ""}`)
    return { data: { ...data, changed: false } }
  }
  if (!linked) { terminal.say(found.is === "ours" ? `The link ${link} gets another target:` : `A link is made at ${link}:`); terminal.say(dim(`${found.is === "ours" ? `${found.to} → ` : ""}${program}`), 4) }
  if (settings && !written) { terminal.say(`Your terminals do not look in ${folder} yet. This is added at the end of ${settings.file}:`); terminal.say(dim(lines!.trimEnd()), 4) }
  if (!await agreed(c)) return { ...onlyShown, data: { ...data, changed: false } }

  if (!linked) {
    mkdirSync(folder, { recursive: true })
    const beside = `${link}.${process.pid}.new`
    try { symlinkSync(program, beside); renameSync(beside, link) } finally { rmSync(beside, { force: true }) }
  }
  if (settings && !written) writeSettings(settings.file, before, `${before ?? ""}${before && !before.endsWith("\n") ? "\n" : ""}${before?.trim() ? "\n" : ""}${lines}`)
  const first = Bun.which(NAME, { PATH: [...looked, folder].join(delimiter) })
  if (first && !same(first, link)) terminal.say(`Done, but ${first} comes first, so that one is started when you type daychain.`)
  else if (!looked.includes(folder) && !settings) terminal.say(`Done. Your shell is not one of zsh, bash and fish, so add ${folder} to the folders in which it looks for commands.`)
  else terminal.say(settings ? "Done. Open a new terminal and type daychain." : "Done. Type daychain in any terminal.")
  return { data: { ...data, first, changed: true } }
}

export async function removePath(c: Called): Promise<Outcome> {
  // A folder that this person's terminals do not look in and that is not theirs either was never used by path:add for them.
  const { terminal, home } = c, looked = searched(c), links = foldersOf(home).filter(folder => folder.startsWith(`${home}/`) || looked.includes(folder)).map(folder => join(folder, NAME)).filter(link => there(link).is === "ours" && mayWrite(dirname(link)))
  const own = foldersOf(home)[0]!, settings = settingsOf(c, own), before = settings && readSettings(settings.file), lines = settings && `${NOTE}\n${settings.line}\n`
  // Other programs may live from that line by now.
  const others = existsSync(own) ? readdirSync(own).filter(name => name !== NAME) : [], takesLine = Boolean(lines && before?.includes(lines) && !others.length)
  if (!links.length && !takesLine) { terminal.say("There is no link to Daychain in the folders of path:add."); return { data: { links, settings: null, changed: false } } }
  for (const link of links) terminal.say(`The link ${link} goes.`)
  if (takesLine) terminal.say(`The two lines of path:add in ${settings!.file} go.`)
  else if (lines && before?.includes(lines)) terminal.say(`The line in ${settings!.file} stays, because there are other programs in ${own}.`)
  const data = { links, settings: takesLine ? settings!.file : null }
  if (!await agreed(c)) return { ...onlyShown, data: { ...data, changed: false } }
  for (const link of links) rmSync(link)
  if (takesLine) writeSettings(settings!.file, before, before!.replace(new RegExp(`\\n?${RegExp.escape(lines!)}`), ""))
  terminal.say("Done. The program itself is still where it was.")
  return { data: { ...data, changed: true } }
}
