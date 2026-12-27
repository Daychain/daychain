// A whole engine on a throwaway repository. The models are scripted and the
// computers are plain folders in which only the engine's own fixed look-up
// scripts run. The "product" is a few text files, and its checks are worked out
// by this file, so nothing a model writes is ever run on this machine.

import { createHash } from "node:crypto"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { ExecResult, Verdict } from "../../src/computer/contract"
import type { Assertion, Computer, ComputerDriver, Principal, Profile, Recipe, Role, TaskSpec } from "../../src/contract"
import { parseProfile } from "../../src/core"
import { createEngine, type Engine, type EngineOptions } from "../../src/engine"
import { type Actor, type Script, scriptedProvider } from "../../src/harness/scripted"
import { SKILLS_FOLDER } from "../../src/memory/beside"
import { listScript } from "../../src/run/collect"
import type { UserTest } from "../../src/run/goal"
import type { Clock } from "../../src/tools/clock"
import { namesScript, textScript } from "../../src/tools/files"
import { lookScript } from "../../src/tools/place"
import { bench, type Bench } from "../git/helpers"

export const ANA: Principal = "person:ana"

/** Time that runs `rate` times as fast, so waits and limits of minutes take a second. Every process with the same zero agrees on it. */
export function fastClock(zero: number, rate = 60): Clock {
  return {
    now: () => Math.floor(zero + (Date.now() - zero) * rate),
    after(ms, then) { const timer = setTimeout(then, ms / rate); return () => clearTimeout(timer) },
  }
}

// ── The product ──────────────────────────────────────────────────────────────

/** src/<name>.txt holds lines "key = value"; test/<name>.test holds lines "expect <file> <key> = <value>". */
export function judge(root: string, check: string): { ok: boolean; output: string } {
  const faults: string[] = [], tests = existsSync(join(root, "test")) ? readdirSync(join(root, "test")).sort() : []
  for (const name of tests) for (const line of readFileSync(join(root, "test", name), "utf8").split("\n").filter(Boolean)) {
    const [, file = "", key = "", value = ""] = /^expect (\S+) (\w+) = (.*)$/.exec(line) ?? []
    if (!file) faults.push(`test/${name}: cannot read ${JSON.stringify(line)}`)
    else if (fact(root, file, key) !== value) faults.push(`test/${name}: ${key} in ${file} should be ${JSON.stringify(value)}`)
  }
  if (check === "all" && existsSync(join(root, "src"))) for (const name of readdirSync(join(root, "src"))) if (readFileSync(join(root, "src", name), "utf8").includes("BROKEN")) faults.push(`src/${name}: the gate found something broken`)
  return { ok: !faults.length, output: faults.join("\n") || "all good" }
}
function fact(root: string, file: string, key: string): string | null {
  if (!existsSync(join(root, file))) return null
  return readFileSync(join(root, file), "utf8").split("\n").find(line => line.startsWith(`${key} = `))?.slice(key.length + 3) ?? null
}

/** Everything the finished product has to say, by assertion. */
export const FACTS: Record<string, [file: string, key: string, value: string]> = {
  "VAL-GREET-001": ["src/greet.txt", "hello", "Hello, Ana"],
  "VAL-GREET-002": ["src/greet.txt", "nobody", "Hello, stranger"],
  "VAL-BYE-001": ["src/bye.txt", "bye", "Goodbye, Ana"],
  "VAL-BYE-002": ["src/bye.txt", "nobody", "Goodbye, stranger"],
}
export const ASSERTIONS: Assertion[] = Object.entries(FACTS).map(([id, [, key, value]]) => ({
  id, title: `The program says ${value}`, surface: "cli", requires: ["command"],
  behaviour: `A person starts the program with the word "${key}${id.includes("BYE") ? " leaving" : ""}" and sees the line "${value}" with exit code 0.`,
}))
export const contentOf = (file: string, keys = Object.values(FACTS).filter(([path]) => path === file)): string => keys.map(([, key, value]) => `${key} = ${value}\n`).join("")
const testOf = (ids: string[]): string => ids.map(id => { const [file, key, value] = FACTS[id]!; return `expect ${file} ${key} = ${value}\n` }).join("")

// ── Computers ────────────────────────────────────────────────────────────────

const OWN = new Set([lookScript, textScript, namesScript, listScript])

/** `home` keeps the computers on disk, so that they outlive a killed engine as containers would. */
export function folderDriver(home: string, onExec: (command: string[], lease: string, root: string) => void = () => {}): ComputerDriver & { left(): string[] } {
  mkdirSync(home, { recursive: true })
  const left = (): string[] => readdirSync(home), busy = new Set<string>()
  return {
    name: "folder", capabilities: new Set(), left,
    probe: async () => ({ ok: true, reason: "" }),
    async create({ recipe, source, lease }): Promise<Computer> {
      // Where memory is short, a step that keeps one computer while it waits for the next waits for ever.
      if (busy.has(lease)) throw new Error("A step asks for a second computer while it still has its first.")
      busy.add(lease)
      const box = realpathSync(mkdtempSync(join(home, "pc-"))), root = join(box, "work")
      writeFileSync(join(box, "lease"), lease)
      cpSync(source, root, { recursive: true, verbatimSymlinks: true })
      // The files of a skill lie beside the project, as they do in a container.
      const inside = (path: string): string => { const at = path.startsWith(`${SKILLS_FOLDER}/`) ? join(box, "skills", path.slice(SKILLS_FOLDER.length)) : path; if (!at.startsWith(`${root}/`) && !at.startsWith(`${box}/skills/`)) throw new Error(`The test computer was asked for ${path}.`); return at }
      let gone = false
      return {
        id: box, driver: "folder", recipe: { ...recipe, workdir: root }, state: () => (gone ? "destroyed" : "ready"),
        async exec(command, options = {}) {
          if (gone) throw new Error("This computer is gone.")
          onExec(command, lease, root)
          const base: ExecResult = { command, exitCode: 0, stdout: "", stderr: "", truncated: false, timedOut: false, ms: 1 }
          if (command[0] === "check") { const { ok, output } = judge(root, command[1]!); return { ...base, exitCode: ok ? 0 : 1, stdout: output } }
          const own = (command[0] === "sh" && command[1] === "-c" && OWN.has(command[2]!)) || (["mkdir", "rm"].includes(command[0]!) && inside(command.at(-1)!))
          if (!own) return { ...base, exitCode: 127, stderr: "not found" }
          const child = Bun.spawn(command, { cwd: root, env: { PATH: "/usr/bin:/bin:/sbin" }, stdout: "pipe", stderr: "pipe", timeout: options.timeoutMs ?? 10_000 })
          const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
          return { ...base, exitCode, stdout, stderr }
        },
        start: async () => {}, open: async () => Promise.reject(new Error("no services")), logs: async () => "",
        writeFile: async (path, content) => { mkdirSync(dirname(inside(path)), { recursive: true }); writeFileSync(inside(path), content) },
        readFile: async path => new Uint8Array(readFileSync(inside(path))),
        destroy: async () => { gone = true; busy.delete(lease); rmSync(box, { recursive: true, force: true }) },
      }
    },
    async sweep(live) {
      const removed = left().filter(name => !live.has(readFileSync(join(home, name, "lease"), "utf8")))
      for (const name of removed) rmSync(join(home, name), { recursive: true, force: true })
      return removed
    },
  }
}

// ── The team ─────────────────────────────────────────────────────────────────

export type Seat = Actor & { role: Role; task: string | null; spec_: TaskSpec | null; model: string; /** Which try of this role on this task it is, from 1. */ nth: number }
export type Cast = {
  tester(seat: Seat): Promise<void>
  coder(seat: Seat): Promise<void>
  /** The answer as an object, or text to send as it is. */
  contract(seat: Seat): unknown; checker(seat: Seat): unknown; plan(seat: Seat): unknown; reviewer(seat: Seat): unknown; whole(seat: Seat): unknown; signer(seat: Seat): unknown; rescuer(seat: Seat): unknown; /** Looks once more into what a reviewer found. */ second(seat: Seat): unknown; /** Decides whether what was agreed contradicts itself. */ confirm(seat: Seat): unknown; orchestrator(seat: Seat): unknown
  /** Makes something for the factory itself. */ toolmaker(seat: Seat): Promise<void>; /** Reads what the toolmaker made. */ reader(seat: Seat): unknown
}

export const finish = (seat: Actor, summary: string, over: Record<string, unknown> = {}) => seat.call("finish", { status: "done", blockedBecause: "", handoff: { summary, done: [], notDone: [], issues: [], files: [], next: "" }, ...over })
/** What this task's coder has to write when it does everything right. */
export const rightCode = (spec: TaskSpec): [string, string] => [spec.paths[0]!, contentOf(spec.paths[0]!)]

export const taskDraft = (key: string, over: Record<string, unknown> = {}) => ({
  key, title: `Teach the program to ${key}`, goal: `Write src/${key}.txt so that the program can ${key} a person by name and a stranger without one.`,
  accept: [`src/${key}.txt holds a line for a named person and a line for a stranger.`], paths: [`src/${key}.txt`], testPaths: [`test/${key}.test`], read: [],
  check: "test", fulfils: ASSERTIONS.map(item => item.id).filter(id => id.includes(key.toUpperCase())), depends: [], kind: "feature", difficulty: 1,
  kickoff: `I would start with the named person in ${key}, and please do not forget the stranger.`, ...over,
})

/** A list the way a model writes it: everything is there, also what is empty. */
export const listed = (assertions: Assertion[], assumptions: string[] = []) => ({ assumptions, absent: [], assertions: assertions.map(({ who = "you", given = {}, ...rest }) => ({ ...rest, who, given: { now: "", before: [], visitors: [], ...given } })) })

export const GOOD: Cast = {
  contract: () => listed(ASSERTIONS),
  checker: () => ({ assertions: ASSERTIONS.map(({ id }) => ({ id, test: "Start the program and compare the line it prints.", needs: [], aid: "", early: false, adds: [], testable: true, problem: "" })), missing: [] }),
  plan: () => ({ tasks: [taskDraft("greet"), taskDraft("bye")] }),
  reviewer: () => ({ verdict: "accept", why: "I compared every line with the task and found no defect.", earlier: [], findings: [] }),
  whole: () => ({ verdict: "accept", why: "The parts fit together.", earlier: [], findings: [] }),
  signer: () => ({ verdict: "accept", why: "Nothing here weakens a protection.", earlier: [], findings: [] }),
  rescuer: seat => ({ cause: "Nobody looked at the right line of the file.", evidence: [attemptIn(seat.spec.brief)], way: "new_approach", instruction: "Copy the lines from the task one by one.", newTests: false, changes: {}, into: [], corrected: [] }),
  second: seat => ({ findings: [...seat.spec.brief.split("# The findings to look into")[1]!.matchAll(/"id":"([^"]+)"/g)].map(([, id]) => ({ id, holds: true, why: "I followed the example and it goes wrong just like that." })) }),
  confirm: () => ({ contradiction: true, faithful: true, why: "The same steps cannot show two different things." }),
  orchestrator: () => "Use the simplest wording, because nobody depends on it yet.",
  toolmaker: seat => finish(seat, "Nothing new is needed.") as Promise<unknown> as Promise<void>,
  reader: () => ({ verdict: "accept", why: "What it says is what I found in the project.", findings: [] }),
  async tester(seat) {
    await seat.call("write", { path: seat.spec_!.testPaths[0], content: testOf(seat.spec_!.fulfils) })
    await finish(seat, `I wrote down what ${seat.spec_!.paths[0]} has to say.`)
  },
  async coder(seat) {
    const [path, content] = rightCode(seat.spec_!)
    await seat.call("write", { path, content })
    await seat.call("run", { check: "test" })
    await finish(seat, `I added the lines to ${path}.`)
  },
}
const attemptIn = (prompt: string): number => Number(/"attempt": (\d+)/.exec(prompt)?.[1] ?? 0)

/** The cast plays through the real harness interface, the real tool server and real HTTP. */
export function play(cast: Partial<Cast>, engine: () => Engine, seen: Seat[] = []): Script {
  const team = { ...GOOD, ...cast }
  return async actor => {
    const { read } = engine(), attempt = read.attempt(actor.spec.attempt)!, before = attempt.task ? read.attemptsOf(attempt.task).filter(other => other.role === attempt.role && other.id < attempt.id).length : 0
    // An earlier task that is only tried again is not on record as work on that task.
    const spec = (attempt.task ? read.task(attempt.task) : ["coder", "senior"].includes(attempt.role) ? read.tasks().find(task => actor.spec.brief.includes(task.spec.title)) : null)?.spec ?? null
    const seat: Seat = Object.assign(actor, { role: attempt.role, task: attempt.task, spec_: spec, model: attempt.pick.model, nth: before + 1 })
    seen.push(seat)
    actor.usage({ fresh: 1000, output: 100, cost: 0.01 })
    const part = /You make one thing that other agents of this team lack/.test(actor.spec.system) ? "toolmaker" : /You read something that a team of agents made for itself/.test(actor.spec.system) ? "reader" : attempt.role === "senior" ? "coder" : attempt.role === "planner" ? (/validation contract for one goal/.test(actor.spec.system) ? "contract" : "plan") : attempt.role === "reviewer" && /check a validation contract/.test(actor.spec.system) ? "checker" : attempt.role === "reviewer" && /finished work of one goal as a whole/.test(actor.spec.system) ? "whole" : attempt.role === "reviewer" && /says that it has the defects listed/.test(actor.spec.system) ? "second" : attempt.role === "reviewer" && /says that no product can show all of them/.test(actor.spec.system) ? "confirm" : (attempt.role as keyof Cast)
    if (part === "coder" || part === "tester" || part === "toolmaker") return team[part](seat)
    const answer = await team[part](seat)
    actor.say(typeof answer === "string" ? answer : JSON.stringify(answer))
  }
}

/** Uses the product as it stands in the computer and writes down what it saw. */
export const honestUser = (home: string, onRun: () => void = () => {}): UserTest => async ({ assertions, computer, tried, revision, evidence }) => {
  onRun()
  const id = `run-${crypto.randomUUID().slice(0, 8)}`, folder = join(evidence, id)
  mkdirSync(folder, { recursive: true })
  if (!computer.id.startsWith(realpathSync(home))) throw new Error("This is not a test computer.")
  const seen = assertions.map(({ id: assertion }) => {
    const [file, key, value] = FACTS[assertion]!, got = fact(computer.recipe.workdir, file, key), text = `asked for ${key}, got ${got}`
    writeFileSync(join(folder, `${assertion}.txt`), text)
    return { assertion, ok: got === value, text }
  })
  const verdicts = seen.map(({ assertion, ok, text }): Verdict => ({ assertion, result: ok ? "pass" : "fail", observed: `I ${text}.`, evidence: [`e-${assertion}`] }))
  for (const verdict of verdicts) tried(verdict, false)
  return {
    id, revision, startedAt: 1, endedAt: 2, model: "user", cost: 0.01, discovered: [], verdicts,
    evidence: seen.map(({ assertion, text }) => ({ id: `e-${assertion}`, kind: "command", assertion, file: `${assertion}.txt`, sha256: createHash("sha256").update(text).digest("hex"), bytes: text.length, at: 1, note: "What the program printed" })),
  }
}

// ── The world ────────────────────────────────────────────────────────────────

export const recipe: Recipe = {
  image: "none", workdir: "/work", setup: [], services: [], checks: { test: ["check", "test"], all: ["check", "all"] }, env: {}, secrets: [], allowHosts: [],
  limits: { memoryMb: 64, cpus: 1, pids: 16, minutes: 5 },
}
export const START = { "README.md": "# Greeter\n\nA program that greets people.\n", "src/base.txt": "name = Greeter\n" }

export const profileFor = (repo: string, over = ""): Profile => parseProfile(`
name: Greeter
gate: all
roles:
  default: [{ harness: scripted, model: small }]
  coder: [{ harness: scripted, model: small }, { harness: scripted, model: medium }]
  senior: [{ harness: scripted, model: big }]
  reviewer: [{ harness: scripted, model: judge }]
  signer: [{ harness: scripted, model: signer }]
  rescuer: [{ harness: scripted, model: big }]
${over.includes("autonomy:") ? "" : "autonomy: { plan: auto, change: auto, merge: auto }"}
${over}`, repo, recipe)

export type World = { bench: Bench; engine: Engine; /** What it was made with. */ options: EngineOptions; /** Starts another engine on the same state, as after a restart. */ again(): Promise<void>; driver: ReturnType<typeof folderDriver>; seats: Seat[]; state: string; close(): Promise<void>; goal(budgetUsd?: number): Promise<string>; until(what: string, done: () => boolean, ms?: number): Promise<void>; /** Waits until the goal is over and gives its last state. */ ended(goal: string): Promise<string>; landed(): { subject: string; task: string }[]; file(path: string): string | null }

export async function world(o: { cast?: Partial<Cast>; profile?: string; options?: Partial<EngineOptions>; /** Prepares the state folder, and may still change the options. */ before?: (state: string, at: Bench) => void; watchUser?: (order: Parameters<UserTest>[0]) => void; onExec?: (command: string[], lease: string, root: string) => void } = {}): Promise<World> {
  const at = bench(START), state = join(at.dir, "state"), home = join(at.dir, "computers"), driver = folderDriver(home, o.onExec), seats: Seat[] = [], clock = fastClock(Date.now())
  o.before?.(state, at)
  const user = honestUser(home), options: EngineOptions = {
    profile: profileFor(at.repo, o.profile), state, clock, random: () => 1, freeMb: () => 4096, driver, userTest: order => { o.watchUser?.(order); return user(order) },
    harnesses: [scriptedProvider(play(o.cast ?? {}, () => engine, seats), clock)], ...o.options,
  }
  let engine: Engine = createEngine(options)
  try { await engine.start() } catch (error) { at.close(); throw error }
  const it: World = {
    bench: at, engine, options, driver, seats, state,
    async again() { it.engine = engine = createEngine(options); await engine.start() },
    async close() { await engine.stop(); at.close() },
    async goal(budgetUsd = 20) {
      const made = await engine.run({ kind: "goal.create", title: "Greet people", body: "The program greets and says goodbye to people by name, and to strangers without one.", budgetUsd, origin: null }, ANA)
      if (!made.ok) throw new Error(made.note)
      return made.id!
    },
    async until(what, done, ms = 15_000) {
      // On a busy machine everything takes longer. So this gives up when nothing has happened for that long, or after three times as much.
      const last = Date.now() + 3 * ms
      for (let end = Date.now() + ms, seen = engine.read.cursor(); !done();) {
        const cursor = engine.read.cursor()
        if (cursor !== seen) [seen, end] = [cursor, Math.min(last, Date.now() + ms)]
        if (Date.now() > end) throw new Error(`This never happened: ${what}.\n${story(engine)}`)
        await Bun.sleep(5)
      }
    },
    async ended(goal) {
      const state = (): string => engine.read.goal(goal)!.state
      await it.until("the goal ends", () => ["done", "done_with_exceptions", "failed", "canceled", "paused"].includes(state()))
      return state()
    },
    landed: () => landedOn(at),
    file: path => { try { return at.git("show", `agents:${path}`) } catch { return null } },
  }
  return it
}
export const landedOn = (at: Pick<Bench, "git">): { subject: string; task: string }[] => at.git("log", "--reverse", "--format=%s%x09%(trailers:key=Task,valueonly,separator=%x2C)", "main..agents").split("\n").filter(Boolean).map(line => { const [subject = "", task = ""] = line.split("\t"); return { subject, task } })

/** What happened, for a test that waits in vain. */
export const story = (engine: Engine): string => [
  JSON.stringify(engine.snapshot().state), ...engine.read.goals().map(goal => `${goal.id} ${goal.state} ${goal.reason} ${goal.heldWhy ?? ""}`),
  ...engine.read.tasks().map(task => `${task.id} ${task.status}/${task.stage} ${task.reason ?? ""} ${task.heldWhy ?? ""}`), ...engine.read.attempts(0).map(a => `#${a.id} ${a.task} ${a.role} ${a.pick.model} ${a.outcome} ${a.reason ?? ""} ${a.detail.slice(0, 300)}`),
  ...engine.waiting().map(item => `waits ${item.id}: ${item.why}`),
].join("\n")
