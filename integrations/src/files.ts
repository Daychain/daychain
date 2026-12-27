// The command line's own folder, and the few ways in which its files are read and written. Everything in it is for this person only.

import { chmodSync, closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join } from "node:path"
import { randomBytes } from "node:crypto"
import { Trouble } from "./trouble"

export type Env = Record<string, string | undefined>
export const homeOf = (env: Env): string => env["HOME"] || homedir()

/** DAYCHAIN_CLIENT_HOME, otherwise ~/.local/state/daychain/client. Not created here. */
export function clientHome(env: Env): string {
  const given = env["DAYCHAIN_CLIENT_HOME"]?.trim()
  if (given && !isAbsolute(given)) throw new Trouble(`DAYCHAIN_CLIENT_HOME has to be a full path. It is ${JSON.stringify(given)}.`, "Set it to a full path, or leave it out.", 2)
  return given || join(homeOf(env), ".local/state/daychain/client")
}

/** Null when it is not there. A file that others can read, or that is a link, is not taken: something else may have put it there. */
export function readPrivate(file: string): string | null {
  let found
  try { found = lstatSync(file) } catch (error) { if (code(error) === "ENOENT" || code(error) === "ENOTDIR") return null; throw error }
  if (!found.isFile()) throw new Trouble(`${file} is not an ordinary file, so it is not used.`, "Look at it and take it away.")
  if (process.getuid && found.uid !== process.getuid()) throw new Trouble(`${file} belongs to somebody else, so it is not used.`, "Look at it and take it away.")
  if ((found.mode & 0o077) !== 0) chmodSync(file, 0o600)
  return readFileSync(file, "utf8")
}

export function writePrivate(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  replace(file, text, 0o600)
}

/** Written beside it and then moved, so that nobody ever reads half a file. */
export function replace(file: string, text: string, mode: number): void {
  const beside = `${file}.${randomBytes(6).toString("hex")}.new`
  try {
    writeFileSync(beside, text, { mode, flag: "wx" })
    chmodSync(beside, mode)
    renameSync(beside, file)
  } catch (error) { rmSync(beside, { force: true }); throw error }
}

/** Two commands can run at once. Whoever writes takes the lock first. One that was left behind by a program that is gone is taken over. */
export async function withLock<T>(file: string, work: () => T | Promise<T>, o = { waitMs: 5_000, oldMs: 30_000 }): Promise<T> {
  const lock = `${file}.lock`, until = Date.now() + o.waitMs
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  for (;;) {
    try { const held = openSync(lock, "wx", 0o600); writeSync(held, String(process.pid)); closeSync(held); break } catch (error) {
      if (code(error) !== "EEXIST") throw error
      if (leftBehind(lock, o.oldMs)) { rmSync(lock, { force: true }); continue }
      if (Date.now() > until) throw new Trouble("Another Daychain command is changing the same list and does not finish.", `Try again. If no other command runs, delete ${lock}.`)
      await Bun.sleep(50)
    }
  }
  try { return await work() } finally { rmSync(lock, { force: true }) }
}
function leftBehind(lock: string, oldMs: number): boolean {
  try {
    if (Date.now() - statSync(lock).mtimeMs < oldMs) return false
    const pid = Number(readFileSync(lock, "utf8"))
    return !Number.isInteger(pid) || pid < 1 || !alive(pid)
  } catch { return false }
}

export function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true } catch (error) { return code(error) === "EPERM" }
}
export const code = (error: unknown): string => (error as NodeJS.ErrnoException)?.code ?? ""

/** The root of the repository that a folder is in, otherwise the folder. */
export function rootOf(folder: string): string {
  for (let at = folder; ; at = dirname(at)) {
    if (existsSync(join(at, ".git"))) return at
    if (dirname(at) === at) return folder
  }
}
