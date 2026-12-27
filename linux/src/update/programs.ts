// The versions of the program on this server, all of them root's.

import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, truncateSync } from "node:fs"
import { dirname, join } from "node:path"
import type { Places } from "../contract"
import { newer, type Release, trusted } from "../program/release"
import { flush, flushTree, point, pointsAt, remove } from "./files"
import { asFactory, environment } from "./hands"

const PREFIX = "versions/"
const current = (where: Places): string => join(where.program, "current")
export const programOf = (where: Places, version: string): string => join(where.program, PREFIX, version, "daychain")
export const versionNow = (where: Places): string => (pointsAt(current(where)) ?? "").slice(PREFIX.length)

export const use = (where: Places, version: string): void => point(current(where), PREFIX + version)
/** From here on nothing can start the service, whoever tries, and so nobody sees half-exchanged data. */
export const useNone = (where: Places): void => point(current(where), `${PREFIX}none`)

/**
 * Puts a release beside the others and gives what its signed line says. It is checked where it lies then, because the file it
 * came from may belong to somebody who changes it in between. `fits` may still refuse it by throwing.
 */
export function place(where: Places, file: string, key: string, fits: (release: Release) => void): Release {
  const half = join(where.program, PREFIX, "incoming.partial")
  remove(half)
  try {
    mkdirSync(half, { recursive: true, mode: 0o755 })
    // The factory's user has to get in, whatever the administrator's umask says.
    chmodSync(half, 0o755)
    copyFileSync(file, join(half, "daychain"))
    const release = trusted(join(half, "daychain"), key), final = dirname(programOf(where, release.version))
    fits(release)
    // A Mac does look at what stands behind a program: with the line there it would not pass for one of ours any more, and get no key from the Keychain.
    if (process.platform === "darwin") truncateSync(join(half, "daychain"), release.bytes)
    chmodSync(join(half, "daychain"), 0o755)
    flushTree(half)
    remove(final)
    renameSync(half, final)
    flush(dirname(final))
    return release
  } catch (error) {
    remove(half)
    throw error
  }
}

/** Asks a program for its version, without the administrator's rights. Throws when it does not run on this machine. */
export async function versionOf(where: Places, program: string): Promise<string> {
  let said = "", fault = ""
  try {
    const child = Bun.spawn([...asFactory(where), program, "--version", "--json"], { cwd: "/", env: environment(where), stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 60_000 })
    ;[said, fault] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
    if (!(await child.exited)) return String((JSON.parse(said) as { data?: { version?: unknown } }).data?.version)
  } catch (error) { fault = (error as Error).message }
  throw new Error(`The new program does not run on this machine: ${fault.trim().split("\n")[0] || "it ended without saying why"}`)
}

/** The one command of the server follows the newest version that a factory here really uses. An older one never takes its place. */
export async function renewCommand(where: Places, version: string): Promise<void> {
  // On a computer nobody types a command of the server.
  if (!where.command) return
  if (existsSync(where.command) && !newer(version, await versionOf(where, where.command).catch(() => "0.0.0"))) return
  const next = `${where.command}.next`
  mkdirSync(dirname(where.command), { recursive: true, mode: 0o755 })
  copyFileSync(programOf(where, version), next)
  chmodSync(next, 0o755)
  flush(next)
  renameSync(next, where.command)
  flush(dirname(where.command))
}

/** Every other version goes: a release can be had again. */
export function keepOnly(where: Places, versions: string[]): void {
  for (const name of readdirSync(join(where.program, PREFIX))) if (!versions.includes(name)) remove(join(where.program, PREFIX, name))
}
