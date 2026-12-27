// Test doubles shared by the tool and harness tests.

import { mkdtempSync, realpathSync } from "node:fs"
import { readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ExecResult } from "../../src/computer/contract.ts"
import type { Principal, Computer, Grant, Question, Recipe, ToolCall } from "../../src/contract.ts"
import { type Clock, systemClock } from "../../src/tools/clock.ts"
import { coreTools } from "../../src/tools/core.ts"
import { namesScript, textScript } from "../../src/tools/files.ts"
import { createLedger } from "../../src/tools/ledger.ts"
import { lookScript } from "../../src/tools/place.ts"
import { createToolServer, type FactoryTool, type Limits } from "../../src/tools/server.ts"

export type Canned = Partial<ExecResult> | (() => Promise<Partial<ExecResult>>)

/**
 * A Computer on a temporary folder. It runs only the engine's own fixed look-up
 * scripts and `mkdir`; every other command gets a canned answer or is refused,
 * so nothing a model writes is ever run on this machine.
 */
export function folderComputer(files: Record<string, string | Uint8Array> = {}, canned: Record<string, Canned> = {}, checks: Recipe["checks"] = { test: ["npm", "test"] }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "daychain-tools-")))
  const ran: string[][] = []
  const own = new Set([lookScript, textScript, namesScript])
  const recipe: Recipe = { image: "none", workdir: root, setup: [], services: [], checks, env: {}, secrets: [], allowHosts: [], limits: { memoryMb: 512, cpus: 1, pids: 64, minutes: 5 } }
  const inside = (path: string) => {
    if (!path.startsWith(`${root}/`)) throw new Error(`the test computer was asked for ${path}`)
    return path
  }
  const computer: Computer = {
    id: "test",
    driver: "folder",
    recipe,
    state: () => "ready",
    async exec(command, options = {}) {
      const base: ExecResult = { command, exitCode: 0, stdout: "", stderr: "", truncated: false, timedOut: false, ms: 5 }
      if ((command[0] === "sh" && command[1] === "-c" && own.has(command[2]!)) || (command[0] === "mkdir" && inside(command.at(-1)!))) {
        const child = Bun.spawn(command, { cwd: root, env: { PATH: "/usr/bin:/bin" }, stdout: "pipe", stderr: "pipe", timeout: options.timeoutMs ?? 10_000 })
        const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
        return { ...base, exitCode, stdout, stderr }
      }
      ran.push(command)
      const answer = canned[command.join(" ")]
      if (answer === undefined) return { ...base, exitCode: 127, stderr: "not found" }
      return { ...base, ...(typeof answer === "function" ? await answer() : answer) }
    },
    start: async () => {},
    open: async () => Promise.reject(new Error("no services")),
    logs: async () => "",
    writeFile: (path, content) => writeFile(inside(path), content),
    readFile: async (path) => new Uint8Array(await readFile(inside(path))),
    destroy: () => rm(root, { recursive: true, force: true }),
  }
  const ready = (async () => {
    for (const [path, content] of Object.entries(files)) await Bun.write(join(root, path), content)
  })()
  return { computer, root, ran, ready, text: (path: string) => readFile(join(root, path), "utf8") }
}

/** Time that moves only when told to. */
export function handClock(start = 1_000_000) {
  let now = start
  let timers: { at: number; then: () => void }[] = []
  const clock: Clock = {
    now: () => now,
    after(ms, then) {
      const timer = { at: now + ms, then }
      timers.push(timer)
      return () => void (timers = timers.filter((one) => one !== timer))
    },
  }
  return {
    clock,
    async advance(ms: number) {
      now += ms
      const due = timers.filter((timer) => timer.at <= now)
      timers = timers.filter((timer) => timer.at > now)
      for (const timer of due) timer.then()
      await Bun.sleep(1)
    },
    waiting: () => timers.length,
  }
}

export const allCore = ["task_get", "read", "search", "edit", "write", "run", "say", "ask", "finish", "tool_search", "tool_call"]

export const coder = (over: Partial<Grant> = {}): Grant => ({
  attempt: 1,
  actor: "agent:coder-1",
  role: "coder",
  task: "T1",
  tools: allCore,
  write: ["src/**"],
  deny: ["src/locked/**"],
  source: true,
  run: "checks",
  sayTo: "task",
  memory: "none",
  ...over,
})

export function factory(o: { clock?: Clock; limits?: Partial<Limits>; extra?: FactoryTool[]; deferred?: FactoryTool[]; raise?: (q: { question: string }) => Promise<{ id: string } | { refused: string }> } = {}) {
  const clock = o.clock ?? systemClock()
  const ledger = createLedger()
  const calls: (Omit<ToolCall, "id"> & { note: string })[] = []
  const messages: { from: Principal; task: string | null; to: string[]; about: string; text: string; answer: boolean }[] = []
  const questions: Pick<Question, "class" | "question" | "advice" | "options">[] = []
  const asked: string[] = []
  const core = coreTools({
    task: async (grant) => `Task ${grant.task}`,
    talk: {
      reach: () => "You can write to: Zelda (tester).",
      say: (grant, message) => { messages.push({ from: grant.actor, task: grant.task, ...message }); return { ok: true, text: "Sent.", more: null } },
      async answer(question) {
        asked.push(question.text)
        return "Use the existing helper."
      },
      async raise(question) {
        questions.push(question)
        return o.raise ? o.raise(question) : { id: "Q1" }
      },
    },
    ledger,
    clock,
  })
  const server = createToolServer({
    core: [...core, ...(o.extra ?? [])],
    deferred: o.deferred ?? [],
    record: (call) => void calls.push(call),
    over: (attempt) => ledger.of(attempt).over,
    clock,
    ...(o.limits ? { limits: o.limits } : {}),
  })
  return { server, ledger, calls, messages, questions, asked, clock }
}

/** Speaks to a tool server the way a harness does. */
export function client(session: { url: string; token: string }) {
  let id = 0
  const raw = (body: unknown, headers: Record<string, string> = {}, method = "POST") =>
    fetch(session.url, { method, headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${session.token}`, ...headers }, ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}) })
  const rpc = async (method: string, params: unknown = {}) => {
    const response = await raw({ jsonrpc: "2.0", id: ++id, method, params })
    const text = await response.text()
    const body = response.headers.get("content-type")?.includes("event-stream") ? text.split("\n").find((line) => line.startsWith("data: "))!.slice(6) : text
    return JSON.parse(body) as { id: number; result?: any; error?: { code: number; message: string } }
  }
  const call = async (name: string, args: unknown = {}) => {
    const { result } = await rpc("tools/call", { name, arguments: args })
    return { ok: !result.isError, text: result.content[0].text as string }
  }
  const list = async () => ((await rpc("tools/list")).result.tools as { name: string }[]).map((tool) => tool.name)
  return { raw, rpc, call, list }
}
