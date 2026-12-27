// Two whole factories with sample data, for trying Daychain from outside: with an agent, with the command line, or by hand. Everything is the real
// thing, except the models of the engines (see engine.ts) and Docker. It lives in the folder that is named, uses ports from 4300 to 4399 and no home of a person.
//
//   bun integrations/test/trial/start.ts <new folder> [name of an outside agent that is let in, for example codex]
//
// In that folder: `daychain` is the command line of this trial, `word` is the owner's word, `project` is a folder to work in. "greeter" is the project
// of the factory "home"; the factory "studio" has the projects "tea-house" and "garden-shop". It ends with Ctrl+C or when its process is stopped.

import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { FIRST_GRANT, type Client } from "../../../api/contract"
import type { Input, Name } from "../../../api/operations"
import { openStore } from "../../../server/src/store"
import { answers } from "../../../server/test/service.harness"
import { openConnections } from "../../src/connections"
import { writePrivate } from "../../src/files"

const WORD = "seven yellow boats sail", root = join(import.meta.dir, "../../..")
const [folder, agent] = [resolve(process.argv[2] ?? ""), process.argv[3] ?? null]
if (!process.argv[2] || existsSync(folder)) throw new Error("Usage: bun start.ts <a folder that is not there yet> [agent]")
const FACTORIES = [{ name: "home", projects: ["Greeter"] }, { name: "studio", projects: ["Tea house", "Garden shop"] }]
const at = (...parts: string[]): string => join(folder, ...parts), children: ReturnType<typeof Bun.spawn>[] = []

for (const part of ["home", "home/.codex", "project", "bin", "client", "tmp"]) mkdirSync(at(part), { recursive: true, mode: 0o700 })
writeFileSync(at("project", "README.md"), "# Notes\n\nNothing here yet.\n")
writeFileSync(at("word"), WORD, { mode: 0o600 })
const env: Record<string, string> = {
  PATH: `${at("bin")}:${process.execPath.replace(/\/[^/]+$/, "")}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin`, HOME: at("home"), USER: "Anna", TMPDIR: at("tmp"), LANG: "en_US.UTF-8", TERM: "xterm", NO_COLOR: "1",
  DAYCHAIN_HOME: at("home"), DAYCHAIN_CLIENT_HOME: at("client"), DAYCHAIN_APP_FOLDER: at("app"), DAYCHAIN_SERVICE: join(root, "tools/daychaind"), DAYCHAIN_COMMAND: at("bin/daychain"),
  CLAUDE_CONFIG_DIR: at("home/.claude"), CODEX_HOME: at("home/.codex"), COPILOT_HOME: at("home/.copilot"), DSH_HOME: at("home/.dsh"),
}
const quoted = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`
writeFileSync(at("bin/daychain"), `#!/bin/sh\nexec env -i ${Object.entries(env).map(([name, value]) => `${name}=${quoted(value)}`).join(" ")} ${quoted(process.execPath)} ${quoted(join(root, "cli/src/main.ts"))} "$@"\n`, { mode: 0o755 })

let ending = false
async function end(code: number): Promise<never> {
  if (!ending) { ending = true; for (const child of children) child.kill("SIGTERM"); await Promise.race([Promise.all(children.map(child => child.exited)), Bun.sleep(10_000)]) }
  process.exit(code)
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void end(0))

function run(name: string, command: string[], more: Record<string, string> = {}): ReturnType<typeof Bun.spawn> {
  const child = Bun.spawn(command, { cwd: folder, env: { ...env, ...more }, stdin: "ignore", stdout: Bun.file(at(`${name}.log`)), stderr: Bun.file(at(`${name}.err`)) })
  children.push(child)
  void child.exited.then(code => { if (!ending) { console.error(`${name} ended with ${code}. See ${at(`${name}.err`)}.`); void end(1) } })
  return child
}
async function until(what: string, is: () => boolean | Promise<boolean>): Promise<void> { for (const stop = Date.now() + 40_000; !await is(); await Bun.sleep(100)) if (Date.now() > stop) { console.error(`${what} did not come.`); await end(1) } }
const free = (from: number): number => { for (let port = from; port < 4390; port++) try { Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response() }).stop(true); return port } catch { /* Somebody has it. */ } throw new Error("Every port from 4300 to 4389 is taken.") }

let port = 4330
for (const { name } of FACTORIES) {
  const home = name === "home" ? at("home") : at(name)
  mkdirSync(home, { recursive: true, mode: 0o700 })
  port = free(port + 1)
  writeFileSync(join(home, "config.json"), JSON.stringify({ name: name === "home" ? "Anna's factory" : "Studio", port }, null, 2))
  // Otherwise the owner would have the name of whoever runs this.
  const store = openStore(join(home, "control.db")); store.set("owner", "Anna"); store.close()
  run(name, [process.execPath, join(import.meta.dir, "service.ts"), home, String(port)])
  await until(name, () => Bun.file(at(`${name}.log`)).text().then(text => text.includes("ready"), () => false))
}
writePrivate(at("client/factories.json"), `${JSON.stringify({ v: 1, factories: [{ id: "c_studio0000000000000000", name: "studio", place: { kind: "here", home: at("studio") }, added: Date.now(), off: false, key: null }] })}\n`)

/** Done, with the owner's word where it is asked for. */
async function sure<N extends Name>(anna: Client, name: N, input: Input<N>): Promise<any> {
  const answer = await anna.any(name, input)
  if (answer.got === "problem") throw new Error(`${name}: ${answer.problem.detail}`)
  if (answer.got !== "ask") return answer.got === "job" ? answer.job : answer.got === "data" ? answer.data : null
  const { result } = await anna.call("asks.settle", { ask: answer.ask.code, seen: answer.ask.seen, yes: true, proof: { kind: "word", answer: WORD } }), given = result as { job?: unknown; problem?: { detail: string } } | null
  if (given?.problem) throw new Error(`${name}: ${given.problem.detail}`)
  return given?.job ?? given
}
// The owner chooses a word, makes the projects, and lets the agent in as `daychain connect` does, without its questions, and with one thing more: the daily limit.
const desk = openConnections({ env })
for (const factory of await desk.all()) {
  const anna: Client = await desk.client(factory, null)
  await anna.call("proofs.add", { kind: "word", name: "My word", answer: WORD })
  for (const title of FACTORIES.find(it => it.name === factory.name)!.projects) {
    const job = await sure(anna, "projects.create", { name: title, starter: "web" } as never)
    await anna.call("events.wait", { of: job.id, seconds: 30 })
    const { result } = await anna.call("jobs.get", { job: job.id }), { project } = result as { project: string }, { digest } = await sure(anna, "projects.setup", answers(project) as never)
    await sure(anna, "approvals.give", { project, seen: digest } as never)
    await until(`The engine of ${title}`, async () => { const goals = await anna.any("goals.list", { project }); return goals.got === "data" && (goals.data as { items: { state: string }[] }).items.some(goal => goal.state === "done") })
  }
  if (agent) {
    const { days, ...grant } = FIRST_GRANT, { token, program } = await sure(anna, "programs.create", { kind: agent, grant: { ...grant, may: [...grant.may, "limits.set"], ends: Date.now() + days * 86_400_000 } } as never)
    desk.keep(factory, agent, token, { program: program.id, ends: program.grant.ends })
  }
  anna.close()
}
console.log(`ready: ${at("bin/daychain")}`)
