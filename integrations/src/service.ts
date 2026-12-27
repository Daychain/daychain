// Starts and stops the factory on this computer. It only ever stops the process that it started itself.

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { ConfigError, stateHome } from "../../server/src/config"
import { askProof } from "../../server/src/proof"
import { alive, clientHome, type Env, homeOf, readPrivate, writePrivate } from "./files"
import { addressHere } from "./lines"
import { Trouble } from "./trouble"

/** The state folder of the factory on this computer. */
export function stateFolder(env: Env): string {
  try { return stateHome(env["DAYCHAIN_HOME"] ? env : { ...env, DAYCHAIN_HOME: join(homeOf(env), ".local/state/daychain/control") }) } catch (error) {
    if (error instanceof ConfigError) throw new Trouble(error.message, "Set DAYCHAIN_HOME to a full path, or leave it out.", 2)
    throw error
  }
}

/** The program of the service: the one that is named, this one when it has everything in it, the one in this repository, the one in the app. */
export function serviceProgram(env: Env): string {
  const places = [env["DAYCHAIN_SERVICE"], import.meta.dir.startsWith("/$bunfs") ? process.execPath : null, join(import.meta.dir, "../../tools/daychaind"), "/Applications/Daychain.app/Contents/MacOS/daychaind", join(homeOf(env), "Applications/Daychain.app/Contents/MacOS/daychaind")]
  const found = places.find(place => place && existsSync(place) && statSync(place).isFile())
  if (!found) throw new Trouble("The program of the factory, daychaind, was not found.", "Install Daychain again, or set DAYCHAIN_SERVICE to its full path.")
  return found
}

type Started = { v: 1; home: string; pid: number; began: string }
const noteOf = (env: Env): string => join(clientHome(env), "service.json")
/** When a process began. With it a number that was given to another program in the meantime is not taken for ours. */
const beganAt = (pid: number): string => Bun.spawnSync(["ps", "-o", "lstart=", "-p", String(pid)], { env: { PATH: "/usr/bin:/bin", LC_ALL: "C" } }).stdout.toString().trim()

export function startedHere(env: Env, home: string): number | null {
  try {
    const note = JSON.parse(readPrivate(noteOf(env)) ?? "null") as Started | null
    return note?.v === 1 && note.home === home && alive(note.pid) && beganAt(note.pid) === note.began ? note.pid : null
  } catch { return null }
}

export type Up = { running: boolean; address: string | null }
export async function up(env: Env, o: { wait: boolean; waitMs?: number }): Promise<Up & { already: boolean; log: string }> {
  const home = stateFolder(env), log = join(home, "service.log"), before = addressHere(home), found = await askProof(before, home)
  if (found.state === "up") return { running: true, address: before, already: true, log }
  if (found.state === "other") throw new Trouble(`Something else answers at ${before}, where the factory would be.`, 'Stop it, or give the factory another port in config.json: {"port": 4181}.')
  const program = serviceProgram(env)
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const out = openSync(log, "a", 0o600), from = statSync(log).size
  const child = Bun.spawn([program, "serve"], { env: { ...env, DAYCHAIN_HOME: home } as Record<string, string>, cwd: home, stdin: "ignore", stdout: out, stderr: out, detached: true })
  closeSync(out)
  writePrivate(noteOf(env), `${JSON.stringify({ v: 1, home, pid: child.pid, began: beganAt(child.pid) } satisfies Started)}\n`)
  child.unref()
  if (!o.wait) return { running: false, address: null, already: false, log }
  for (const until = Date.now() + (o.waitMs ?? 30_000); Date.now() < until; await Bun.sleep(100)) {
    if (child.exitCode !== null) {
      const said = readFileSync(log).subarray(from).toString().trim().split("\n").slice(-4).join(" ").slice(-600)
      throw new Trouble(`The factory stopped at once.${said ? ` It said: ${said}` : ""}`, `The whole log is in ${log}.`)
    }
    const at = addressHere(home)
    if ((await askProof(at, home)).state === "up") return { running: true, address: at, already: false, log }
  }
  throw new Trouble("The factory was started, but it does not answer yet.", `See ${log}, and try daychain status in a moment.`, 5)
}

/** False: it was not running. */
export async function down(env: Env, o: { waitMs?: number } = {}): Promise<boolean> {
  const home = stateFolder(env), pid = startedHere(env, home)
  if (pid === null) {
    if ((await askProof(addressHere(home), home)).state !== "up") return false
    throw new Trouble("This factory was not started with daychain up, so it is not stopped here.", "Stop it where it was started: in the app, or in the terminal in which it runs.")
  }
  process.kill(pid, "SIGTERM")
  for (const until = Date.now() + (o.waitMs ?? 30_000); Date.now() < until; await Bun.sleep(50)) if (!alive(pid)) return true
  throw new Trouble("The factory was asked to stop and has not finished yet.", `It ends when its running steps are put away. See ${join(home, "service.log")}.`)
}

/** Makes this person's own sign-in at the factory on this computer. Whoever can read the state folder is its owner already. */
export function tokenHere(env: Env, home: string): string {
  const made = Bun.spawnSync([serviceProgram(env), "token", "new", "--label", "Command line on this computer", "--role", "owner"], { env: { ...env, DAYCHAIN_HOME: home } as Record<string, string>, timeout: 20_000 })
  const token = made.stdout.toString().trim().split("\n").at(-1)?.trim() ?? ""
  if (made.exitCode !== 0 || !/^\S{20,200}$/.test(token)) throw new Trouble("A sign-in for this computer could not be made.", "Run daychain factory:doctor, and see service.log in the state folder.")
  return token
}
