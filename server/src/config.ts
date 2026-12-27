// Where daychaind keeps its state and how it is set up.
// Everything comes from DAYCHAIN_HOME and the optional config.json inside it.
// The setup of a server (linux/src/commands/settings.ts) writes the same file.

import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { homedir, totalmem } from "node:os"
import { isAbsolute, join, resolve } from "node:path"
import { isHalfMoved, keepOf } from "../../linux/src/backup/home"
import type { Settings } from "./parts"
import { nameHasUnseen } from "./text"

export type FixtureWorkstream = { id: string; name: string; engine: "fixture" }

export type HostWorkstream = {
  id: string
  name: string
  engine: "host"
  /** Unix socket of the project host. Absolute path. */
  socket: string
  /** The host's SQLite database. Opened read-only. Absolute path. */
  db: string
  /** The repository the host works on. Task files are read from plan/tasks inside it. Absolute path. */
  repo: string
}

/** An engine of Daychain that somebody else starts. Those of the projects made here are not in the file: projects/ keeps them and engines/ starts them. */
export type EngineWorkstream = { id: string; name: string; engine: "engine"; /** Its private socket. Absolute path. */ socket: string }

export type WorkstreamConfig = FixtureWorkstream | HostWorkstream | EngineWorkstream

/**
 * Which model speaks as the Orchestrator is said by each project's own approved factory, for its foreman. What stands here counts only for projects
 * without factory files: engines that somebody else runs, and the example. "none" switches the conversations off altogether. Null: nothing was said.
 */
export type OrchestratorConfig = { provider: "claude" | "codex" | "pi" | "none"; model: string } | null

export type Config = {
  /** The state directory, absolute, created with mode 0700. */
  home: string
  /** Path of the store, `<home>/control.db`. */
  db: string
  /** Path of the owner token for the local desktop shell, `<home>/desktop.token`. */
  desktopToken: string
  /** Null: no port at all. */
  port: number | null
  bind: string
  /** Engines that were there before Daychain and that it only looks at. */
  workstreams: WorkstreamConfig[]
  orchestrator: OrchestratorConfig
  /** More names the service answers to in the Host header, besides its bind address and localhost. Lower case, no port. */
  hosts?: string[]
  /** The directory of the built app. Absolute. Left out, the service serves the app that ships next to it. */
  app?: string
  /** Hosts in a private network that secrets may go to. Passed on to the vault as it is. */
  inside?: string[]
} & Partial<Omit<Settings, "port" | "bind" | "hosts">>

/** A problem in config.json or the environment, worded for the person who has to fix it. */
export class ConfigError extends Error {}

export const DEFAULT_PORT = 4180
export const DEFAULT_BIND = "127.0.0.1"
/** The longest path that a private socket may have on every system this runs on. */
const SOCKET_PATH = 100
/** Every name that config.json may hold. */
const NAMES = ["name", "zone", "port", "bind", "hosts", "address", "door", "admin", "localSignIn", "computersMb", "demo", "updatesFrom", "copiesIn", "copiesKept", "workstreams", "orchestrator", "app", "inside"]

/** Replaces a leading "~" with the home directory. Other paths are returned unchanged. */
export function expandHome(path: string): string {
  if (path === "~") return homedir()
  return path.startsWith("~/") ? join(homedir(), path.slice(2)) : path
}

/** The state directory: DAYCHAIN_HOME, or ~/.local/state/daychain/control. Not created here. */
export function stateHome(env: Record<string, string | undefined> = process.env): string {
  const given = env.DAYCHAIN_HOME?.trim()
  if (!given) return join(homedir(), ".local/state/daychain/control")
  const path = expandHome(given)
  if (!isAbsolute(path)) throw new ConfigError(`DAYCHAIN_HOME must be an absolute path. It is "${given}".`)
  return resolve(path)
}

export const configFile = (home: string): string => join(home, "config.json")

/** What stands in config.json now, not checked yet. An empty object when there is no file. */
export function readRaw(home: string): unknown {
  const file = configFile(home)
  if (!existsSync(file)) return {}
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch (e) {
    throw new ConfigError(`${file} is not valid JSON: ${(e as Error).message}`)
  }
}

/** Creates the state directory (mode 0700), reads config.json when there is one and checks it. Without a file everything has its usual value and there is no project. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const home = stateHome(env)
  // The service finishes that before it comes here. A folder that is made now would be a second one, with an empty record in it.
  if (isHalfMoved(keepOf(home))) throw new ConfigError("The data of this factory was being moved when the computer stopped. Start Daychain: it finishes that first.")
  mkdirSync(home, { recursive: true, mode: 0o700 })
  chmodSync(home, 0o700)
  const file = configFile(home), raw = readRaw(home)
  return { home, db: join(home, "control.db"), desktopToken: join(home, "desktop.token"), ...parseConfig(raw, file) }
}

/** Checks the content of a config file. `where` names the file in error messages. */
export function parseConfig(raw: unknown, where = "config.json"): Omit<Config, "home" | "db" | "desktopToken"> {
  const fail = (text: string): never => {
    throw new ConfigError(`${where}: ${text}`)
  }
  const object = (v: unknown, what: string, allowed: string[]): Record<string, unknown> => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return fail(`${what} must be an object.`)
    for (const key of Object.keys(v)) if (!allowed.includes(key)) fail(`${what} has an unknown setting "${key}". Allowed: ${allowed.join(", ")}.`)
    return v as Record<string, unknown>
  }
  const text = (v: unknown, what: string): string => {
    if (typeof v !== "string" || !v.trim()) return fail(`${what} must be a text that is not empty.`)
    return v.trim()
  }
  const path = (v: unknown, what: string): string => {
    const p = expandHome(text(v, what))
    if (!isAbsolute(p)) fail(`${what} must be an absolute path or start with "~/". It is "${v}".`)
    return resolve(p)
  }

  const yes = (v: unknown, what: string): boolean => (typeof v === "boolean" ? v : fail(`${what} must be true or false.`))
  /** The value that a name has, when the file has it. What stands there as null means "none" and not "as usual". */
  const said = <T>(name: string, read: (v: unknown) => T): Record<string, T> => (top[name] === undefined ? {} : { [name]: read(top[name]) })
  const socket = (v: unknown, what: string): string => {
    const p = path(v, what)
    return Buffer.byteLength(p) > SOCKET_PATH ? fail(`${what} is longer than the ${SOCKET_PATH} letters that a socket can have.`) : p
  }

  const top = object(raw, "the file", NAMES)

  const port = top.port === undefined ? DEFAULT_PORT : top.port
  if (port !== null && (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535)) fail(`"port" must be a whole number from 1 to 65535, or null for none.`)

  const bind = top.bind === undefined ? DEFAULT_BIND : text(top.bind, `"bind"`)
  if (!/^[0-9A-Za-z.:-]+$/.test(bind)) fail(`"bind" must be an address such as 127.0.0.1.`)

  const list = top.workstreams ?? []
  if (!Array.isArray(list)) fail(`"workstreams" must be a list.`)
  const seen = new Set<string>()
  const workstreams = (list as unknown[]).map((item, i): WorkstreamConfig => {
    const what = `workstream ${i + 1}`
    const w = object(item, what, ["id", "name", "engine", "socket", "db", "repo"])
    const id = text(w.id, `${what}: "id"`)
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) fail(`${what}: "id" may hold lower-case letters, digits and "-", at most 32 characters. It is "${id}".`)
    if (seen.has(id)) fail(`${what}: the id "${id}" is used twice.`)
    seen.add(id)
    const name = text(w.name, `${what}: "name"`)
    if (name.length > 60) fail(`${what}: "name" is longer than 60 characters.`)
    if (w.engine === "fixture") {
      for (const key of ["socket", "db", "repo"]) if (w[key] !== undefined) fail(`${what}: a fixture workstream takes no "${key}".`)
      return { id, name, engine: "fixture" }
    }
    if (w.engine === "host")
      return {
        id,
        name,
        engine: "host",
        socket: path(w.socket, `${what}: "socket"`),
        db: path(w.db, `${what}: "db"`),
        repo: path(w.repo, `${what}: "repo"`),
      }
    if (w.engine === "engine") {
      for (const key of ["db", "repo"]) if (w[key] !== undefined) fail(`${what}: an engine of Daychain takes no "${key}".`)
      return { id, name, engine: "engine", socket: socket(w.socket, `${what}: "socket"`) }
    }
    return fail(`${what}: "engine" must be "engine", "host" or "fixture".`)
  })

  const o = object(top.orchestrator ?? {}, `"orchestrator"`, ["provider", "model"]), provider = o.provider
  if (provider !== undefined && provider !== "claude" && provider !== "codex" && provider !== "pi" && provider !== "none") fail(`"orchestrator.provider" must be "claude", "codex", "pi" or "none".`)
  const model = o.model === undefined ? "" : text(o.model, `"orchestrator.model"`)
  if (provider !== "none" && (provider === undefined) !== (model === "")) fail(`"orchestrator" needs both "provider" and "model". Leave it out to use what each project's factory says.`)

  const names = top.hosts ?? []
  if (!Array.isArray(names)) fail(`"hosts" must be a list of names.`)
  const hosts = (names as unknown[]).map((item, i) => {
    const name = text(item, `"hosts" entry ${i + 1}`).toLowerCase()
    if (!/^[0-9a-z.-]{1,253}$/.test(name) && !/^\[[0-9a-f:.]+\]$/.test(name))
      fail(`"hosts" entry ${i + 1} must be a name or address without a port, such as "laptop.example.net". It is "${item}".`)
    return name
  })

  return {
    port: port as number | null,
    bind,
    workstreams,
    orchestrator: provider === undefined ? null : { provider: provider as NonNullable<OrchestratorConfig>["provider"], model },
    hosts,
    ...said("app", v => path(v, `"app"`)),
    ...said("name", v => {
      const name = text(v, `"name"`)
      return name.length > 120 || nameHasUnseen(name) ? fail(`"name" must be plain text of at most 120 characters.`) : name
    }),
    ...said("zone", v => (isZone(text(v, `"zone"`)) ? text(v, `"zone"`) : fail(`"zone" must be a time zone such as Europe/Amsterdam. It is "${v}".`))),
    ...said("address", v => (v === null ? null : address(v, fail))),
    ...said("door", v => (v === null ? null : socket(v, `"door"`))),
    ...said("admin", v => (v === null ? null : socket(v, `"admin"`))),
    ...said("localSignIn", v => yes(v, `"localSignIn"`)),
    ...said("demo", v => yes(v, `"demo"`)),
    ...said("updatesFrom", v => (v === null ? null : listAddress(v, fail))),
    ...said("copiesIn", v => (v === null ? null : path(v, `"copiesIn"`))),
    ...said("copiesKept", v => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 1_000 ? v : fail(`"copiesKept" must be a whole number from 1 to 1000.`))),
    ...said("computersMb", v => (typeof v === "number" && Number.isInteger(v) && v >= LEAST_COMPUTERS_MB ? v : fail(`"computersMb" must be a whole number of megabytes, at least ${LEAST_COMPUTERS_MB}.`))),
    ...said("inside", v => (Array.isArray(v) ? v.map((item, i) => text(item, `"inside" entry ${i + 1}`)) : fail(`"inside" must be a list of names.`))),
  }
}

export const LEAST_COMPUTERS_MB = 512

export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone })
    return !isAbsolute(zone)
  } catch {
    return false
  }
}

/** The address from outside, in one spelling. Only https: whoever is outside sends a sign-in along. */
function address(v: unknown, fail: (text: string) => never): string {
  const url = typeof v === "string" && URL.canParse(v.trim()) ? new URL(v.trim()) : null
  if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") return fail(`"address" must be an https address without anything after its name, such as https://factory.example.com. It is ${JSON.stringify(v)}.`)
  return url.origin
}

/** Where newer versions are listed. What comes from there is signed, and https keeps to oneself which factory asks. Without it only on this computer. */
function listAddress(v: unknown, fail: (text: string) => never): string {
  const url = typeof v === "string" && URL.canParse(v.trim()) ? new URL(v.trim()) : null
  const here = url?.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)
  if (!url || !(url.protocol === "https:" || here) || url.username || url.password || url.search || url.hash) return fail(`"updatesFrom" must be an https address, such as https://downloads.example.com/daychain. It is ${JSON.stringify(v)}.`)
  return url.href.replace(/\/+$/, "")
}

/** All settings of the service with everything filled in that nobody said. */
export function settingsOf(c: Pick<Config, "home" | "port" | "bind" | "hosts"> & Partial<Settings>): Settings {
  const door = join(c.home, "door.sock"), outside = c.address ?? null, hosts = c.hosts ?? []
  return {
    name: c.name ?? "Daychain",
    zone: c.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    port: c.port,
    bind: c.bind,
    // The address from outside is a name of this service, or the page behind it would be refused.
    hosts: outside && !hosts.includes(new URL(outside).hostname) ? [...hosts, new URL(outside).hostname] : hosts,
    address: outside,
    door: c.door !== undefined ? c.door : Buffer.byteLength(door) > SOCKET_PATH ? null : door,
    admin: c.admin ?? null,
    localSignIn: c.localSignIn ?? true,
    computersMb: c.computersMb ?? usualComputersMb(totalmem() / 1024 / 1024),
    demo: c.demo ?? false,
    updatesFrom: c.updatesFrom ?? null,
    copiesIn: c.copiesIn ?? null,
    copiesKept: c.copiesKept ?? USUAL_COPIES,
  }
}
/** One is made every day, so that is two weeks. */
export const USUAL_COPIES = 14
/** A quarter of the machine, and never so little that not even one computer of 1 GB fits. */
export const usualComputersMb = (machineMb: number): number => Math.max(1_024, Math.floor(machineMb / 4 / 512) * 512)
