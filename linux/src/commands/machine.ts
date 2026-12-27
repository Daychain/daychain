// The server that a command works on. Everything a command changes goes through here, in steps that are either done or not done, also when the power
// goes. Only the tests give another root, or answer the programs of a server themselves.

import { chmodSync, copyFileSync, mkdirSync, renameSync } from "node:fs"
import { dirname, join } from "node:path"
import { flush, point, writeWhole } from "../update/files"

export type Ran = { code: number; out: string; err: string }
export type Run = (words: string[], input?: string | Uint8Array, ms?: number) => Promise<Ran>
export type Machine = {
  root: string
  /** The path on this machine of a path on the server. */
  at(path: string): string
  administrator: boolean
  /** Something was changed since the command began. */
  changed: boolean
  /** Runs a program that only looks. It gets seconds: one that hangs ends with SILENT. */
  look(words: string[], input?: string): Promise<Ran>
  /** Runs a program that changes something, and throws what it said when it fails. */
  change(words: string[], input?: string | Uint8Array): Promise<string>
  folder(path: string, mode: number, user: string, group: string): Promise<void>
  /** Root's file, whole or not at all. Never for a folder in which the factory's user can write: that user could put a link there. */
  write(path: string, text: string, mode: number): void
  copy(from: string, to: string, mode: number): void
  link(path: string, to: string): void
  /** A file, or a folder with all that is in it. Of a link only the link goes. It stays on the disk on which it begins. */
  remove(path: string): Promise<void>
}

const PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
/** Longer than any change here should take. Stopping the service waits up to five minutes for its sessions. */
const CHANGE_MS = 6 * 60_000
const LOOK_MS = 20_000
/** The number that timeout(1) ends with. */
export const SILENT = 124

export const runHere: Run = async (words, input, ms = CHANGE_MS) => {
  let child, late = false
  try { child = Bun.spawn(words, { cwd: "/", env: { PATH, LC_ALL: "C", HOME: "/root" }, stdin: input === undefined ? "ignore" : Buffer.from(input), stdout: "pipe", stderr: "pipe" }) } catch { return { code: 127, out: "", err: `There is no program ${words[0]}.` } }
  const limit = setTimeout(() => { late = true; child.kill("SIGKILL") }, ms), said = Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]), code = await child.exited
  clearTimeout(limit)
  // What it started may live on and hold these open.
  if (late) return { code: SILENT, out: "", err: `it did not answer within ${Math.round(ms / 1000)} seconds` }
  const [out, err] = await said
  return { code, out: out.trim(), err: err.trim() }
}

export function machine(root = "/", run: Run = runHere, administrator = process.getuid!() === 0): Machine {
  const here: Machine = {
    root, administrator, changed: false,
    at: (path) => (root === "/" ? path : join(root, path)),
    look: (words, input) => run(words, input, LOOK_MS),
    async change(words, input) {
      here.changed = true
      const { code, out, err } = await run(words, input)
      if (code !== 0) throw new Error(`"${words.join(" ")}" failed: ${(err || out || `it ended with ${code}`).slice(0, 400)}`)
      return out
    },
    async folder(path, mode, user, group) {
      here.changed = true
      mkdirSync(path, { recursive: true, mode: 0o755 })
      await here.change(["chown", "--no-dereference", `${user}:${group}`, path])
      await here.change(["chmod", mode.toString(8), path])
    },
    write(path, text, mode) { here.changed = true; writeWhole(path, text, mode) },
    copy(from, to, mode) {
      here.changed = true
      const next = `${to}.next`
      copyFileSync(from, next); chmodSync(next, mode); flush(next)
      renameSync(next, to); flush(dirname(to))
    },
    link(path, to) { here.changed = true; point(path, to) },
    async remove(path) { await here.change(["rm", "-rf", "--one-file-system", "--", path]) },
  }
  return here
}
