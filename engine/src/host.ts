// Puts one engine together for one project of an approved factory: the programs
// that run models, the sealed computers, whoever tries the product, the keys and
// the private socket. The engine itself takes all of this from outside.

import { extendOver } from "../../extend/src/line"
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { Assertion, Checkpoint, Computer, Crew, HarnessProvider, Profile, Role, Session, SessionEvent } from "./contract"
import { docker } from "./computer/docker"
import { localComputers, type Room } from "./computer/registry"
import { ProfileError, type Recovered } from "./core"
import { hold, inOrder, nothingOutside, type Outside, outsideHolds } from "./core/holds"
import { createEngine, type Engine } from "./engine"
import { minimalEnv } from "./harness/child"
import { claudeProvider } from "./harness/claude"
import { codexProvider } from "./harness/codex"
import { piProvider } from "./harness/pi"
import type { ProgramOptions } from "./harness/program"
import { containers } from "./look/computers"
import { createSources } from "./route/sources"
import { BrokenOff, type UserTest } from "./run/goal"
import { serve } from "./serve"
import { TALK_RULES, type TalkRules, type Voice } from "./talk/types"
import { type Clock, systemClock } from "./tools/clock"
import type { Commands } from "./validate/surfaces/cli"
import { defaultLimits, run } from "./validate/user-testing"

/** What the engine takes from an approved factory. A ResolvedFactory of factory/src/contract.ts is one. */
export type Approved = {
  digest: string
  tree: "inside" | "separate"
  projects: { id: string; path: string | null; profile: Profile; untested: string[] }[]
  crew: Crew["seats"]
  manner: string
  budgets: { goalUsd: number }
  /** Left out in what was approved before there were voices. */
  workers?: { name: string; names: string[]; voices?: Record<string, Voice> }[]
  language?: string | null
  talk?: TalkRules
}
/** Names and voices by role, from the worker who has it. An older factory has none, and everybody then speaks plainly. */
export function crewOf({ crew: seats, manner, workers = [], language = null, talk = TALK_RULES }: Approved): Crew {
  const of = (role: string) => workers.find(({ name }) => name === (seats[role as Role] ?? null)?.worker), roles = Object.keys(seats)
  return { seats, manner, language, talk, names: Object.fromEntries(roles.map(role => [role, of(role)?.names ?? []])), voices: Object.fromEntries(roles.map(role => [role, of(role)?.voices ?? {}])) }
}

export type HostOptions = {
  /** The service's socket for connectors, and the word that opens it. */
  extend?: { socket: string; token: string }
  factory: Approved
  /** Folder with the factory's files. */
  tree: string
  /** Which project of the factory. May be left out when it has only one. */
  project?: string | undefined
  /** Folder of this engine alone. Created when missing. */
  state: string
  socket: string
  /** Folder in which an update or a restore puts a file to hold the factory back. */
  holds?: string | undefined
  room?: Room
  zone?: string | undefined
  /** Settings and keys, see `programHelp` and `secretsIn`. */
  env: Record<string, string | undefined>
  /** Folder of all of Daychain on this machine. Codex keeps its sign-in there on a Mac. */
  home: string
  clock?: Clock
  /** Model programs besides those known here, or in their place when they have the same name. For tests and demonstrations. */
  harnesses?: (engine: () => Engine) => HarnessProvider[]
}

export type Host = {
  engine: Engine
  project: string
  digest: string
  recovered: Recovered
  /** Starts nothing new for this reason until it is called with null. No person can lift it from the outside. */
  hold(why: string | null): void
  stop(): Promise<void>
}

/** The settings, the approval or the machine have to change first. Trying again as things are changes nothing. */
export class CannotStart extends Error {}

export const programHelp = `  DAYCHAIN_CLAUDE, DAYCHAIN_CODEX, DAYCHAIN_PI  where the program is, when it is not on the PATH
  DAYCHAIN_CODEX_HOME   a Codex folder with a sign-in of its own and no personal instructions
  DAYCHAIN_CLAUDE_HOME  a Claude Code folder with a sign-in of its own
Keys and other secrets: a file secrets_<NAME> in CREDENTIALS_DIRECTORY, or a variable <NAME>`

export async function openHost(o: HostOptions): Promise<Host> {
  const { factory, env, state, clock = systemClock() } = o, project = projectOf(factory, o.project)
  const profile: Profile = {
    ...project.profile, repo: project.path!, paths: { ...project.profile.paths, untested: project.untested }, budgets: { ...project.profile.budgets, goalUsd: factory.budgets.goalUsd },
  }
  try { mkdirSync(state, { recursive: true, mode: 0o700 }); chmodSync(state, 0o700) } catch (error) { throw new CannotStart(`${state} cannot be used: ${(error as Error).message}`) }

  const secret = secretsIn(env), sources = createSources({ providers: profile.providers, models: profile.models, key: secret, clock })
  // Always the same folder, so that a later start ends and removes what a killed engine left running.
  const scratch = join(state, "turns")
  mkdirSync(scratch, { recursive: true, mode: 0o700 })
  const programs = programsFor(profile, { env: minimalEnv(env), scratch, clock, sources }, env, o.home), given = o.harnesses?.(() => engine) ?? [], harnesses = [...given, ...programs.filter(({ id }) => given.every(other => other.id !== id))]

  const computers = localComputers(o.room), { memoryMb } = profile.recipe.limits
  // When Docker is silent this is not known yet. The engine finds that out itself, says so and tries again.
  const total = await computers.totalMb().catch(() => null)
  if (total !== null && memoryMb > total) throw new CannotStart(`A computer of ${project.id} needs ${memoryMb} MB of memory, and all computers together may use ${total} MB here. Allow more with --computers-mb, or give its runner a smaller machine.`)
  const free = await watchMemory(computers.freeMb, clock)

  let own: string | null = null
  const files = o.holds ? outsideHolds(o.holds) : nothingOutside, outside: Outside = {
    look: () => { const found = files.look(); return own === null || found.some(item => item.reason === "update") ? found : inOrder([...found, hold("update", own, null)]) },
    lift: files.lift,
  }
  const secrets = Object.fromEntries(profile.recipe.secrets.flatMap(name => { const value = secret(name); return value === null ? [] : [[name, value]] }))
  const lacking = profile.recipe.secrets.filter(name => !Object.hasOwn(secrets, name))
  if (lacking.length) { free.stop(); throw new CannotStart(`${project.id} needs ${lacking.join(", ")} to be tried out, and nobody gave ${lacking.length === 1 ? "it" : "them"}.`) }

  let engine: Engine
  const make = (): Engine => createEngine({
    profile, state, clock, random: Math.random, freeMb: free.now, harnesses, sources, driver: computers.drivers[0]!, userTest: tryOut(harnesses, secrets), secrets, startAt: "HEAD", outside, machines: () => containers(docker),
    crew: crewOf(factory), ...(o.extend ? { extend: side => extendOver(o.extend!.socket, o.extend!.token, { ...side, project: project.id }) } : {}), factory: { digest: factory.digest, tree: factory.tree === "separate" ? o.tree : null }, ...(o.zone ? { zone: o.zone } : {}),
  })
  // A record of a newer Daychain, for example. The database itself reports its faults with a code, and those may pass.
  try { engine = make() } catch (error) { free.stop(); throw (error as { code?: string }).code ? error : new CannotStart((error as Error).message) }
  let recovered: Recovered
  try { recovered = await engine.start() } catch (error) {
    free.stop()
    await engine.stop()
    throw error instanceof ProfileError ? new CannotStart(error.message) : error
  }
  try {
    const served = await serve(engine, { socket: o.socket, clock })
    return {
      engine, project: project.id, digest: factory.digest, recovered,
      hold(why) { own = why },
      async stop() { free.stop(); await served.stop(); await engine.stop() },
    }
  } catch (error) {
    free.stop()
    await engine.stop()
    throw error
  }
}

function projectOf({ projects }: Approved, id: string | undefined): Approved["projects"][number] {
  const names = projects.map(project => project.id).join(", ") || "none", found = id === undefined ? projects : projects.filter(project => project.id === id)
  if (!found.length) throw new CannotStart(`This factory has no project ${id ?? ""}. Its projects are: ${names}.`.replace("  ", " "))
  if (found.length > 1) throw new CannotStart(`This factory has more than one project, and each has an engine of its own. Say which with --project: ${names}.`)
  const [project] = found as [Approved["projects"][number]]
  if (project.path === null) throw new CannotStart(`Nobody has said yet where ${project.id} is on this machine.`)
  if (!existsSync(project.path)) throw new CannotStart(`${project.path} does not exist, and ${project.id} was there.`)
  return project
}

// ── Model programs ───────────────────────────────────────────────────────────

/** The programs that the factory's models need. One that is not known here is left to the engine, which says that it is missing. */
function programsFor(profile: Profile, shared: Omit<ProgramOptions, "command">, env: HostOptions["env"], home: string): HarnessProvider[] {
  const server = process.platform === "linux", user = shared.env["HOME"] ?? "", claude = env["DAYCHAIN_CLAUDE_HOME"] || (server ? join(user, ".claude") : null)
  const known: Record<string, () => HarnessProvider> = {
    claude: () => claudeProvider({ ...shared, command: [env["DAYCHAIN_CLAUDE"] || "claude"], ...(claude ? { env: { ...shared.env, CLAUDE_CONFIG_DIR: claude } } : {}) }),
    // On a server the user is the factory's own, and so is the sign-in. On a Mac it is a person's.
    codex: () => codexProvider({ ...shared, command: [env["DAYCHAIN_CODEX"] || "codex"], home: env["DAYCHAIN_CODEX_HOME"] || (server ? join(user, ".codex") : join(home, "codex")) }),
    pi: () => piProvider({ ...shared, command: [env["DAYCHAIN_PI"] || "pi"] }),
  }
  return [...new Set(Object.values(profile.roles).flat().map(pick => pick.harness))].flatMap(name => (Object.hasOwn(known, name) ? [known[name]!()] : []))
}

/** A secret by its name: from the folder that systemd gives a service, otherwise from the environment. */
export function secretsIn(env: HostOptions["env"]): (name: string) => string | null {
  const folder = env["CREDENTIALS_DIRECTORY"]
  return name => {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name)) return null
    const file = folder ? join(folder, `secrets_${name}`) : null
    return (file && existsSync(file) ? readFileSync(file, "utf8").replace(/\r?\n$/, "") : env[name]) || null
  }
}

// ── Memory ───────────────────────────────────────────────────────────────────

const MEASURE_MS = 5_000
/** The scheduler leaves this much alone. The computers have an amount of their own, from which nothing has to be left. */
const LEFT_ALONE_MB = 1_024

/** What new work may use: the part of the computers, and on Linux, where they share it with everything else, what the machine has left. */
async function watchMemory(freeMb: () => Promise<number>, clock: Clock): Promise<{ now(): number; stop(): void }> {
  let free = Infinity, cancel = (): void => {}, stopped = false
  const measure = async (): Promise<void> => {
    // Unknown is not empty: making a computer then shows what is wrong.
    free = Math.min((await freeMb().catch(() => Infinity)) + LEFT_ALONE_MB, machineFreeMb())
    if (!stopped) cancel = clock.after(MEASURE_MS, () => void measure())
  }
  await measure()
  return { now: () => free, stop: () => { stopped = true; cancel() } }
}
function machineFreeMb(): number {
  if (process.platform !== "linux") return Infinity
  const [, kb] = /^MemAvailable:\s+(\d+) kB$/m.exec(readFileSync("/proc/meminfo", "utf8")) ?? []
  return kb === undefined ? Infinity : Math.floor(Number(kb) / 1024)
}

// ── Trying the product ───────────────────────────────────────────────────────

const MOST_WORDS = 2_000
/** Whoever tries a behaviour reads that one alone, so how the wish was read has to stand there. What does not fit is left out whole. */
export function withReadings(assertions: Assertion[], assumed: string[]): Assertion[] {
  if (!assumed.length) return assertions
  return assertions.map(assertion => {
    let behaviour = `${assertion.behaviour}\n\nThe wish left some things open, and this is how they were read. Go by it where it is about this:`
    for (const item of assumed) if (behaviour.length + item.length + 3 <= MOST_WORDS) behaviour += `\n- ${item}`
    return { ...assertion, behaviour }
  })
}

/** Has the user tester use the product. When its model could not be reached, that says nothing about the product, so the run fails instead. */
function tryOut(harnesses: HarnessProvider[], secrets: Record<string, string>): UserTest {
  return async ({ assertions: agreed, assumed, computer, tried, spent, beyond, shownBy, zone, ways, noWay, pick, second, revision, evidence, limits, onUsage, signal }) => {
    const provider = harnesses.find(({ id }) => id === pick.harness)
    if (!provider) throw new Error(`There is no harness called ${pick.harness}.`)
    let unreachable: string | null = null
    const assertions = withReadings(agreed, assumed)
    const watched: HarnessProvider = { ...provider, id: provider.id, start: spec => heard(provider.start(spec), event => { if (event.type === "ended" && event.why === "unavailable") unreachable = event.detail }) }
    const caps = await provider.probe()
    if (!caps.ok || !caps.toolsOff) throw new Error(caps.reason || `${provider.id} does not show that its own tools are off.`)
    // Without it the first one is asked again, so that it is out of reach stops nothing.
    const other = second && harnesses.find(({ id }) => id === second.harness)
    const found = await run(assertions, computer, {
      tester: { provider: watched, pick }, ...(other ? { second: { provider: other, pick: second } } : {}), revision, evidenceRoot: evidence, commands: assertions.some(({ surface }) => surface === "cli") ? await commandsOf(computer) : {}, secrets, signal,
      limits: { minutes: Math.min(defaultLimits.minutes, limits.minutes), steps: Math.min(defaultLimits.steps, limits.turns), usd: Math.min(defaultLimits.usd, limits.usd / assertions.length) },
      onVerdict: tried, onSpent: spent, beyond, shownBy, zone, ways, noWay,
      onUsage: ({ fresh, cached, output, cost }) => onUsage({ fresh, cached, output, usd: cost }),
    })
    if (unreachable !== null) throw new BrokenOff(unreachable, found)
    return found
  }
}

function heard(session: Session, hear: (event: SessionEvent) => void): Session {
  const events = async function* (): AsyncGenerator<SessionEvent> { for await (const event of session.events) { hear(event); yield event } }
  return { events: events(), send: text => session.send(text), stop: why => session.stop(why) }
}

/** The product's own commands, by the names that its package.json gives them. A person would have them on the PATH after installing it. */
export async function commandsOf(computer: Computer): Promise<Commands> {
  const { workdir } = computer.recipe, read = async (path: string): Promise<string | null> => computer.readFile(join(workdir, path)).then(bytes => new TextDecoder().decode(bytes), () => null)
  let said: { name?: unknown; bin?: unknown }
  try { said = JSON.parse((await read("package.json")) ?? "{}") ?? {} } catch { return {} }
  const short = String(said.name ?? "").split("/").at(-1)!, all: Record<string, unknown> = typeof said.bin === "string" ? { [short]: said.bin } : { ...(said.bin ?? {}) }
  const commands: Commands = {}
  for (const [name, path] of Object.entries(all)) {
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(name) || typeof path !== "string" || path.split("/").includes("..")) continue
    // Its first line says what runs it, as it does for a person.
    const [, runner = ""] = /^#!\s*([^\r\n]+)/.exec((await read(path)) ?? "") ?? []
    commands[name] = [...runner.split(/\s+/).filter(Boolean), join(workdir, path)]
  }
  return commands
}

/** For whoever starts this in a terminal or reads its log: what it does by itself and where people are asked. */
export const asksPeople = ({ autonomy }: Profile): string => { const asked = (["plan", "change", "merge"] satisfies Checkpoint[]).filter(name => autonomy[name] === "ask"); return asked.length ? `People are asked before each ${asked.join(", ")}.` : "People are only asked when something is theirs to decide." }
