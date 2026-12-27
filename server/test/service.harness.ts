// The whole service for tests of projects: real factory files and real git, with stand-ins for what would cost money or need the network. The model
// programs are small scripts, engines are test/stand-in/engine.ts, and images are a list. Every call is held against the forms of api/operations.

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Api, ApiOptions, CallAt, Caller, Handlers } from "../../api/contract"
import { fault, type Input, type Name, operation, type Output } from "../../api/operations"
import { loadConfig } from "../src/config"
import type { Images } from "../src/engines/images"
import { engineFolder } from "../src/engines/index"
import { startService, type Service, type ServiceOptions } from "../src/service"
import { tempDir } from "./helpers"

export const PACE = { look: 15, pauses: [30, 60], healthy: 60_000, silent: 400, first: 5_000, dead: 1_000, stop: 3_000 }
export const person = (role: "owner" | "member" = "owner", name = "anna"): Caller => ({ kind: "person", person: { id: name, name: "Anna", role }, signIn: "s1", surface: "app" })
export const program = { kind: "program", person: { id: "anna", name: "Anna", role: "owner" }, program: { id: "claude-code-anna", name: "Claude Code for Anna", grant: {} }, signIn: "s2", surface: "agent", says: null } as unknown as Caller
export async function until<T>(check: () => T | Promise<T>, what = "It", ms = 10_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; ; ) { const found = await check(); if (found) return found as NonNullable<T>; if (Date.now() > end) throw new Error(`${what} did not happen in time.`); await Bun.sleep(10) }
}
export function git(folder: string, ...args: string[]): string {
  const done = Bun.spawnSync(["git", "-c", "user.name=Anna", "-c", "user.email=anna@example.invalid", "-c", "core.hooksPath=/dev/null", ...args], { cwd: folder, env: { PATH: process.env["PATH"]!, HOME: "/var/empty", GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" } })
  if (!done.success) throw new Error(`git ${args[0]}: ${done.stderr}`)
  return done.stdout.toString().trim()
}
/** A small product of a person, with a test and a start. */
export function product(folder: string, o: { commit?: boolean } = {}): string {
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, "package.json"), JSON.stringify({ name: "shop", scripts: { test: "node --test", start: "node server.js --port 3000" } }))
  writeFileSync(join(folder, "README.md"), "# Garden shop\n\nSells plants to people with small gardens.\n")
  writeFileSync(join(folder, "server.js"), "require('node:http').createServer((_, a) => a.end('plants')).listen(3000)\n")
  git(folder, "init", "--quiet", "--initial-branch=main")
  if (o.commit !== false) { git(folder, "add", "--all"); git(folder, "commit", "--quiet", "-m", "Begin") }
  return folder
}

export function harness(o: Partial<ServiceOptions> & { settings?: object; home?: string; env?: Record<string, string> } = {}) {
  const root = tempDir(), home = o.home ?? join(root, "h"), bin = join(root, "bin"), user = join(root, "u")
  for (const folder of [home, bin, user]) mkdirSync(folder, { recursive: true })
  if (o.settings) writeFileSync(join(home, "config.json"), JSON.stringify(o.settings))
  const script = (name: string, body: string): string => { const file = join(bin, name); writeFileSync(file, `#!/bin/sh\n${body}\n`); chmodSync(file, 0o755); return file }
  const claude = script("claude", 'if [ "$1 $2" = "auth status" ]; then echo \'{"loggedIn": true}\'; else echo "claude $*" >> "$0.asked"; fi'), codex = script("codex", 'case "$1 $2" in "login status") echo "Not logged in"; exit 1;; "login --device-auth") echo "Open https://auth.example.com/device and type"; echo "  ABCD-12345"; sleep 1;; esac')
  // Nothing of the computer that runs the test may be in here: neither its keys nor its model programs.
  const env = { PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: user, LANG: "en_US.UTF-8", DAYCHAIN_CLAUDE: claude, DAYCHAIN_CODEX: codex, ...o.env }
  const there = new Set<string>(), fetched: string[] = [], picture = { docker: true, fails: "" }
  const images: Images = {
    runs: async () => (picture.docker ? { ok: true, reason: "Docker 29 is running." } : { ok: false, reason: "Docker is not running." }), has: async image => (picture.docker ? there.has(image) : null), memoryMb: async () => 8_000,
    async fetch(image) { fetched.push(image); await Bun.sleep(20); if (picture.fails) throw new Error(picture.fails); there.add(image) },
  }
  // Stands in for api/: it answers one path, and keeps what it was given so that a test can use it.
  const api: { given: ApiOptions | null; closed: number } = { given: null, closed: 0 }
  const createApi = (given: ApiOptions): Api => { api.given = given; return { fetch: async request => (new URL(request.url).pathname === "/api/v1/here" ? Response.json({ here: true }) : null), call: () => Promise.reject(new Error("Not in this test.")), offered: () => [], async close() { api.closed++ } } }
  const start = (more: Partial<ServiceOptions> = {}): Service => startService({ config: { ...loadConfig({ DAYCHAIN_HOME: home }), orchestrator: o.models ? null : { provider: "none", model: "" } }, port: 0, bind: "127.0.0.1", appDir: join(home, "none"), version: "9.9.9", env, engineCommand: [process.execPath, join(import.meta.dir, "stand-in/engine.ts")], pace: PACE, images, createApi, syncEveryMs: 25, ...o, ...more })
  let service = start()

  async function call<N extends Name>(name: N, input: Input<N>, o: { by?: Caller; try?: boolean; if?: string } = {}): Promise<Output<N>> {
    const handler = ({ ...service.own, ...(api.given?.service.chat ?? {}) } as Handlers)[name], it = operation(name), whole = { ...defaults(name), ...(input as object) } as Input<N>, wrong = fault(it.in, whole)
    if (!handler) throw new Error(`Nobody answers ${name}.`)
    if (wrong) throw new Error(`The test calls ${name} wrongly: ${wrong.says}`)
    const at: CallAt = { caller: o.by ?? person(), now: Date.now(), request: "rq_1", port: null, options: { ...(o.try ? { try: true } : {}), ...(o.if === undefined ? {} : { if: o.if }) }, signal: new AbortController().signal }
    const answer: any = await (handler.run as any)(whole, at), data = answer && typeof answer === "object" && "data" in answer && ("job" in answer || "file" in answer || "version" in answer || "once" in answer) ? answer.data : answer, bad = fault(it.out, JSON.parse(JSON.stringify(data)))
    if (bad) throw new Error(`${name} answers in the wrong form: ${bad.at} ${bad.says}`)
    return "file" in (answer ?? {}) ? answer : data
  }
  const defaults = (name: Name): object => Object.fromEntries(Object.entries(operation(name).in.properties ?? {}).flatMap(([field, { default: usual }]) => (usual === undefined ? [] : [[field, usual]])))
  /** Waits for the end of a job and gives its result. */
  async function done(job: Output<"jobs.get">): Promise<any> {
    const end = await until(() => { const now = service.jobs.get(job.id); return now?.ended ? now : null }, `The job ${job.operation}`)
    if (end.state !== "done") { const { detail = end.says, code } = (end.error ?? {}) as { detail?: string; code?: string }; throw Object.assign(new Error(detail), { code }) }
    return end.result
  }
  return {
    root, home, user, bin, env, api, images: { there, fetched, picture }, call, done,
    get service() { return service },
    async again(more: Partial<ServiceOptions> = {}) { await service.stop(); service = start(more); await service.up },
    /** What the stand-in of a project's engine was given and did. */
    said(id: string): any[] {
      const row = service.projects.row(id), found = service.projects.factory(id), part = service.projects.part(id)
      const file = row && found?.factory.id && part ? join(engineFolder(home, found.factory.id, part.id), "said.jsonl") : ""
      return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
    },
    up: (id: string) => until(() => service.engines.view(id)?.is === "up", `The engine of ${id}`),
    /** Changes how the stand-in of a project's engine behaves: see test/stand-in/engine.ts. */
    does(id: string, words: string): void { writeFileSync(join(engineFolder(home, service.projects.factory(id)!.factory.id!, service.projects.part(id)!.id), "do"), words) },
    get: async (path: string, headers: Record<string, string> = {}) => (await fetch(`${service.url}${path}`, { headers: { authorization: `Bearer ${tokenOf(service, root)}`, ...headers } })).json() as Promise<any>,
  }
}
/** A project of its own with a yes, whose engine runs. */
export async function running(it: Harness, name = "Garden shop"): Promise<string> {
  const found = await it.done(await it.call("projects.create", { name, starter: "web" })), id = found.project
  const { digest } = await it.call("projects.setup", answers(id))
  await it.call("approvals.give", { project: id, seen: digest! })
  await it.up(id)
  return id
}
export async function refused(work: Promise<unknown>): Promise<{ code: string; message: string }> { try { await work } catch (error) { return error as { code: string; message: string } } throw new Error("It was not refused.") }
export type Harness = ReturnType<typeof harness>
/** The sign-in of the app on this computer. */
function tokenOf(service: Service, root: string): string {
  const file = join(root, "here.token")
  service.people.signInHere(file, "on")
  return readFileSync(file, "utf8").trim()
}
/**
 * What a person does with a request of their own: the way in said where to answer it, and they answer there with their word. Needs the real api/.
 * `ask` calls /api/v1 with their sign-in. Gives the settled request.
 */
export async function sayYes(ask: (method: "GET" | "POST", path: string, o?: { body?: object }) => Promise<{ status: number; body: any }>, refusal: { error?: string; code?: string }): Promise<any> {
  const code = /daychain confirm ([A-Z2-9]{4})\b/.exec(refusal.error ?? "")?.[1]
  if (!code) throw new Error(`Nobody was told where to say yes: ${JSON.stringify(refusal)}`)
  if (!(await ask("GET", "/proofs")).body.items.length) await ask("POST", "/proofs", { body: { kind: "word", name: "My word", answer: WORD } })
  const { body: asked } = await ask("GET", `/asks/${code}`), said = await ask("POST", `/asks/${code}/settle`, { body: { seen: asked.seen, yes: true, proof: { kind: "word", answer: WORD } } })
  if (said.body.state !== "yes" || said.body.carried !== "done") throw new Error(`The yes did not count: ${JSON.stringify(said.body)}`)
  return said.body
}
export const WORD = "the garden is green in may"
/** What a person answers when they take what is proposed. */
export const answers = (project: string) => ({ project, about: "Sells plants.", preset: "balanced" as const, dayUsd: 10, maker: "claude-code/sonnet", judge: "claude-code/opus" })
