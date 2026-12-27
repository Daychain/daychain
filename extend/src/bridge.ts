// The service's end of the line to its engines (line.ts): opens everything of one
// factory, and gives each engine what belongs to its own project.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { chmodSync, mkdirSync, rmSync } from "node:fs"
import { createServer } from "node:net"
import { dirname } from "node:path"
import type { ToolContext, ToolDef } from "../../engine/src/contract"
import { bad } from "../../engine/src/tools/result"
import type { Earlier, Extended, ExtendedOptions, Grant, Id, OutsideCall, Principal, Role, ToolResult, TrialRun } from "../contract"
import { type About, type Answers, type Line, lineOver } from "./line"
import { openExtend } from "./whole"

export type Served = { whole: Extended; /** Goes to the engine over standard input, with its keys. */ token: string; close(): Promise<void> }

// ── Several projects of one factory ──────────────────────────────────────────

/** Each engine counts its own attempts, tasks and goals from 1. Here they are told apart by the project. 20 bits for the project and 32 for the attempt fit into one number. */
const EACH = 2 ** 32
const wide = (project: string, attempt: number): number => (parseInt(createHash("sha256").update(project).digest("hex").slice(0, 5), 16) + 1) * EACH + attempt
/** The number that the engine gave it. */
export const attemptOf = (attempt: number): number => attempt % EACH
const named = (project: string, id: Id | null): Id | null => (id === null ? null : `${project}:${id}`)
const plain = (id: Id | null): Id | null => (id === null ? null : id.slice(id.lastIndexOf(":") + 1))
const forEngine = (call: OutsideCall): OutsideCall => ({ ...call, attempt: attemptOf(call.attempt), task: plain(call.task), goal: plain(call.goal) })

// ── In the service ───────────────────────────────────────────────────────────

const MOST_SESSIONS = 500, HELLO_MS = 10_000
/** Opens everything of one factory and waits for its engines on `path`. */
export async function serveExtend(options: Omit<ExtendedOptions, "about" | "ask" | "keep" | "workshop" | "strangers">, path: string): Promise<Served> {
  const token = randomBytes(32).toString("base64url"), engines = new Map<string, Line>(), all = new Set<Line>(), sessions = new Map<number, { project: string; about: About; tools: Map<string, ToolDef> | null }>()
  /** What is not known here counts as the careful case. */
  const about = (attempt: number): About => sessions.get(attempt)?.about ?? { goal: null, person: null, strangers: true }
  const of = (project: string | undefined): Line => { const found = project === undefined ? engines.values().next().value : engines.get(project); if (!found) throw new Error("The engine of this project does not run."); return found }
  const inSession = (attempt: number): Line => of(sessions.get(attempt)?.project ?? "")
  const projectOf = (id: Id): string => id.slice(0, Math.max(0, id.lastIndexOf(":")))
  const heard = (project: string, grant: Grant, now: About): Grant => {
    const attempt = wide(project, grant.attempt), before = sessions.get(attempt)
    sessions.delete(attempt)
    sessions.set(attempt, { project, about: { ...now, goal: named(project, now.goal), strangers: now.strangers || before?.about.strangers === true }, tools: before?.tools ?? null })
    if (sessions.size > MOST_SESSIONS) sessions.delete(sessions.keys().next().value!)
    return { ...grant, attempt, task: named(project, grant.task) }
  }
  const whole = await openExtend({
    ...options, about: grant => about(grant.attempt), strangers: attempt => about(attempt).strangers,
    ask: (call, card) => inSession(call.attempt).call<Id>("ask", { call: forEngine(call), card }),
    keep: (attempt, name, text) => inSession(attempt).call<string>("keep", { attempt: attemptOf(attempt), name, text }),
    workshop: {
      make: async ({ tree, ...job }) => { const made = await of(undefined).call<any>("make", { ...job, tree: Object.fromEntries(tree) }); return { ...made, files: new Map(Object.entries(made.files)) } },
      review: job => of(undefined).call("review", job),
      again: job => of(projectOf(job.task)).call<TrialRun>("again", { ...job, task: plain(job.task) }),
      earlier: async task => (engines.has(projectOf(task)) ? of(projectOf(task)).call<Earlier | null>("earlier", { task: plain(task) }) : null),
    },
  })

  const answers = (project: string): Answers => ({
    async tools({ grant, about: now }: { grant: Grant; about: About }) {
      const mine = heard(project, grant, now), tools = await whole.tools(mine), session = sessions.get(mine.attempt)
      if (session) session.tools = new Map(tools.map(tool => [tool.name, tool]))
      return tools.map(({ name, hint, schema, effect, outside }) => ({ name, hint, schema, effect, ...(outside ? { outside } : {}) }))
    },
    async run({ grant, about: now, name, args }: { grant: Grant; about: About; name: string; args: Record<string, unknown> }, signal: AbortSignal): Promise<ToolResult> {
      const mine = heard(project, grant, now), tool = sessions.get(mine.attempt)?.tools?.get(name) ?? (await whole.tools(mine)).find(one => one.name === name)
      return tool ? tool.run({ grant: mine, computer: null, signal } as ToolContext, args) : bad("This cannot be used any more. Go on without it.")
    },
    settle: async ({ call, answer, by }: { call: Id; answer: "yes" | "no" | "goal"; by: Principal }) => forEngine(await whole.settle(call, answer, by)),
    answers: ({ task, reader }: { task: Id; reader: { attempt: number; role: Role } }) => whole.answers(named(project, task)!, { ...reader, attempt: wide(project, reader.attempt) }).map(forEngine),
    used: ({ attempt, task, ...line }: Parameters<Extended["grow"]["used"]>[0]) => whole.grow.used({ ...line, attempt: wide(project, attempt), task: named(project, task) }),
  })
  const server = createServer(socket => {
    let known = false
    const late = setTimeout(() => socket.destroy(), HELLO_MS), begin: Answers = {
      hello({ token: said, project }: { token: string; project: string }) {
        const right = Buffer.from(token), given = Buffer.from(String(said))
        if (known || given.length !== right.length || !timingSafeEqual(given, right) || typeof project !== "string" || !project) { setImmediate(() => socket.destroy()); throw new Error("This line is not for you.") }
        known = true
        clearTimeout(late)
        Object.assign(begin, answers(project))
        // An engine that comes back takes the place of the one before.
        engines.get(project)?.end()
        engines.set(project, line)
        void line.gone.then(() => { if (engines.get(project) === line) engines.delete(project) })
      },
    }, line = lineOver(socket, begin)
    all.add(line)
    void line.gone.then(() => { clearTimeout(late); all.delete(line) })
  })
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  rmSync(path, { force: true })
  await new Promise<void>((done, failed) => { server.once("error", failed); server.listen(path, () => done()) })
  chmodSync(path, 0o600)
  return {
    whole, token,
    async close() {
      await whole.close()
      for (const line of all) line.end()
      await new Promise<void>(done => server.close(() => done()))
      rmSync(path, { force: true })
    },
  }
}
