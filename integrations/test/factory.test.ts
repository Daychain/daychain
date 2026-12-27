// A factory that is made to somebody's wishes without opening a file: once by a person who only types commands, once by an outside agent that only has
// its tools and a person who says yes. After each of them a goal is worked on, by the engine that the service starts and with models that play a part,
// and what every agent was told is held against what was wished. The service, the command line, the tools, the files and git are the real ones.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { answers, harness, type Harness, until } from "../../server/test/service.harness"
import { engineFolder } from "../../server/src/engines"
import { openStore } from "../../server/src/store"
import { open, type Screen } from "../../cli/test/screen"
import { resolve } from "../../factory/src/index"
import { program, throwaway } from "./help"

const line = join(import.meta.dir, "line.ts"), WORD = "seven yellow boats sail", { home, env, done } = throwaway(), folder = join(home, "greeter"), at = env["DAYCHAIN_HOME"]!
type Seen = { role: string; pick: { harness: string; model: string; effort?: string }; limits: { minutes: number; turns: number; usd: number }; system: string; brief: string }
type Ran = { out: string; err: string; code: number; json(): any }
let it: Harness, project = ""

const run = async (args: string[], o: { input?: string } = {}): Promise<Ran> => {
  const child = Bun.spawn([process.execPath, line, ...args], { cwd: folder, env: env as Record<string, string>, stdin: o.input === undefined ? "ignore" : new Blob([o.input]), stdout: "pipe", stderr: "pipe", timeout: 40_000 })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { out, err, code, json: () => JSON.parse(out) }
}
const seat = (args: string[]): Screen => open(["script", "-q", "/dev/null", process.execPath, line, ...args], { cwd: folder, env: env as Record<string, string>, columns: 140, rows: 60 })
/** What a person types, and their word where it is asked for. Gives everything they saw. */
async function types(args: string[]): Promise<string> {
  const screen = seat(args)
  const asked = await Promise.race([screen.see("Your word means yes").then(() => true), screen.exit.then(() => false)])
  if (asked) screen.type(`${WORD}\r`)
  const code = await screen.exit
  if (code !== 0) throw new Error(`daychain ${args.join(" ")} ended with ${code}:\n${screen.text()}`)
  // The screen breaks a long sentence wherever it is full.
  return screen.text().replace(/\s+/g, " ")
}
const data = async (args: string[]): Promise<any> => { const got = await run([...args, "--json"]); if (got.code !== 0) throw new Error(`daychain ${args.join(" ")}: ${got.out}${got.err}`); return got.json().data }

const rpc = (id: number, method: string, params: object = {}): string => `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`
const hello = rpc(1, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "my-agent", version: "1.0" } }) + `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`
type Told = { wrong: boolean; text: string; data: any }
const tool = async (name: string, input: object): Promise<Told> => {
  const { out } = await run(["mcp", "--as", "my-agent"], { input: hello + rpc(2, "tools/call", { name, arguments: input }) }), { result } = out.trim().split("\n").map(text => JSON.parse(text) as any).find(({ id }) => id === 2)
  return { wrong: result.isError ?? false, text: result.content.map(({ text }: { text: string }) => text).join("\n"), data: result.structuredContent }
}

const engineAt = (): string => { const found = it.service.projects.factory(project)!, part = it.service.projects.part(project)!; return engineFolder(at, found.factory.id!, part.id) }
const here = (): string[] => ["--project", project]
const seats = (): Seen[] => { const file = join(engineAt(), "seats.jsonl"); return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(text => JSON.parse(text) as Seen) : [] }
const files = (path: string): string => readFileSync(join(at, "projects", project, ".daychain", path), "utf8")
/** Waits until the engine works by the factory as it was agreed to last, and until a goal is over. Gives what everybody was told who worked on it. */
async function worked(title: string, start: () => Promise<string>): Promise<Seen[]> {
  const { inForce } = await resolve({ tree: join(at, "projects", project, ".daychain"), home: at }), by = join(engineAt(), "works-by")
  await until(() => existsSync(by) && readFileSync(by, "utf8") === inForce!.digest, "The new version")
  const before = seats().length, goal = await start()
  await until(async () => (await data(["goals:get", goal, "--project", project])).goal.state === "done", `${title} (${goal})`, 40_000)
  return seats().slice(before)
}

beforeAll(async () => {
  mkdirSync(at, { recursive: true, mode: 0o700 }); mkdirSync(folder, { recursive: true })
  // Otherwise the owner would have the name of whoever runs this.
  const store = openStore(join(at, "control.db")); store.set("owner", "Anna"); store.close()
  it = harness({ home: at, createApi: undefined, engineCommand: [process.execPath, join(import.meta.dir, "trial/own.ts")] } as Parameters<typeof harness>[0])
  await it.service.up
  it.service.people.signInHere(join(home, "here.token"), "on")
  const owner = (await it.call("people.list" as never, {} as never) as { items: { id: string; role: string }[] }).items.find(({ role }) => role === "owner")!.id
  for (let i = 0; i < 6; i++) writeFileSync(join(home, `token-${i}`), it.service.people.book.addDevice(owner, { name: `Command line ${i}`, surface: "cli" as never, way: "here", login: null }, null).token)
  program(home, "daychaind", `for f in "${home}"/token-*; do cat "$f"; rm "$f"; exit 0; done; exit 1`)
  program(home, "daychain", `exec "${process.execPath}" "${line}" "$@"`)
  env["DAYCHAIN_SERVICE"] = join(home, "bin/daychaind"); env["DAYCHAIN_COMMAND"] = join(home, "bin/daychain")
  const screen = seat(["proofs:add", "word", "My word"])
  await screen.see("A new word"); screen.type(`${WORD}\r`); await screen.see("The same again"); screen.type(`${WORD}\r`)
  expect(await screen.exit).toBe(0)
}, 60_000)
afterAll(async () => { await it?.service.stop(); done() }, 30_000)

/** A project that is ready to work, made at the terminal. */
async function begins(name: string): Promise<void> {
  const job = (await run(["projects:create", name, "--starter", "none", "--json"])).json().job.id as string
  project = (await until(async () => { const now = await data(["jobs:get", job]); return now.state === "running" ? null : now }, "The project")).result.project
  const { about, preset, dayUsd, maker, judge } = answers(project)
  // Nobody knows how an empty folder is tested. It is said, and a command says it to the factory.
  expect(await types(["projects:setup", "--about", about, "--preset", preset, "--day-usd", String(dayUsd), "--maker", maker, "--judge", judge, ...here()])).toContain("Nothing is merged without one.")
  expect(await types(["settings:set", `local/${project}/checks/test`, '["check","test"]', ...here()])).toContain(`Work on ${project} can begin with it.`)
  expect(await types(["approvals:give", ...here()])).toContain("You said yes.")
  await it.up(project)
}
const PICK = (model: string, effort = "") => JSON.stringify({ program: "claude-code", provider: null, model, effort })

test("only with commands: a project that is ready, and then a worker, its models, a rule, a limit and how much is asked", async () => {
  await begins("Greeter")

  const worker = await types(["parts:create", "worker", "gardener", "--about", "Builds what people see.", "--says", "You build pages for people with small gardens.", "--picks", PICK("haiku", "low"), "--step", "build", ...here()])
  expect(worker).toContain("Who does this step (build): @daychain/coder becomes gardener.")
  expect(worker).toContain("It is one version of the factory, and can be taken back.")
  // Another model from the same maker changes nothing about who sees the files, so nobody is asked.
  expect(await types(["routing:set", "coder", "--picks", PICK("sonnet", "high"), "--picks", PICK("opus", "high"), ...here()])).toContain("Model of this worker (gardener): haiku (low), with claude-code becomes sonnet (high), with claude-code.")
  await types(["parts:create", "skill", "prices", "--about", "When you show a price to a person.", "--says", "Always show the price with tax.", ...here()])
  await types(["settings:set", "manner", "Write short sentences.", ...here()])
  expect(await types(["settings:set", "budgets.attemptTurns", "33", ...here()])).toContain("becomes 33.")
  expect(await types(["settings:set", "autonomy.plan", "auto", ...here()])).toContain("The factory could build something you did not mean.")
  expect(files("workers/gardener/worker.md")).toContain("You build pages for people with small gardens.")


  const told = await worked("The program greets", async () => (await data(["goals:create", "The program greets people", "--budget-usd", "5", ...here()])).id), of = (role: string) => told.filter(seen => seen.role === role)
  expect(of("coder").length).toBeGreaterThan(0)
  for (const { pick, limits, system, brief } of of("coder")) {
    expect([pick.model, pick.effort, limits.turns]).toEqual(["sonnet", "high", 33])
    expect(system).toContain("You build pages for people with small gardens."); expect(system).toContain("Write short sentences.")
    expect(brief).toContain("skill:prices When you show a price to a person.")
  }
  // Whoever judges is somebody else, and is not told the rules for making.
  for (const { pick, system, brief } of of("reviewer")) { expect(pick.model).toBe("opus"); expect(system + brief).not.toMatch(/small gardens|skill:prices/) }
}, 150_000)

/** What an agent asked for, and a person agrees to at their own terminal. Gives what they read there. */
async function agreed(input: object): Promise<string> {
  const asked = await tool("change", input), code = /daychain confirm ([A-Z0-9]{4})/.exec(asked.text)?.[1]
  if (!code) throw new Error(`Nobody was asked: ${asked.text}`)
  return types(["confirm", code])
}

test("only with the tools of an outside agent: the same things, with the yes of a person where it takes one", async () => {
  await begins("Flower shop")
  // It asks to be let in, and the person gives it what an ordinary one does not get: it may ask for changes of the factory.
  const code = /daychain confirm ([A-Z0-9]{4})/.exec((await tool("status", {})).text)![1]!
  await types(["confirm", code])
  const own = (await data(["programs:list"])).items.find((one: { kind: string; state: string }) => one.state !== "ended")
  for (const call of ["parts.create", "routing.set", "settings.set"]) await types(["programs:give", own.id, call])

  expect((await tool("find", { words: "make a worker" })).text).toContain("parts.create")
  const pick = (model: string, effort = "") => ({ program: "claude-code", provider: null, model, effort }), change = (call: string, input: object, more: object = {}) => ({ call, input: { project, ...input }, ...more })
  const shown = await tool("change", change("parts.create", { kind: "worker", name: "florist", about: "Builds the shop.", says: "You build a shop that sells flowers.", picks: [pick("haiku", "low")], step: "build" }, { try: true }))
  expect(shown.text).toContain("Who does this step (build): @daychain/coder becomes florist.")
  expect(existsSync(join(at, "projects", project, ".daychain/workers/florist"))).toBe(false)
  expect(await agreed(change("parts.create", { kind: "worker", name: "florist", about: "Builds the shop.", says: "You build a shop that sells flowers.", picks: [pick("haiku", "low")], step: "build" }))).toContain("You build a shop that sells flowers.")
  expect(await tool("change", change("routing.set", { role: "coder", picks: [pick("sonnet", "low")] }))).toMatchObject({ wrong: false, text: expect.not.stringContaining("Nothing was done yet") })
  // The model that judges would judge itself then. So this is asked, although nobody else gets to see the files.
  expect((await tool("change", change("routing.set", { role: "coder", picks: [pick("opus")] }))).text).toContain("The same model that did the work, in a fresh start.")
  await agreed(change("parts.create", { kind: "skill", name: "bouquets", about: "When you name a flower.", says: "Use the name that people say, and not the Latin one.", roles: ["coder"] }))
  expect((await tool("change", change("settings.set", { key: "budgets.attemptTurns", value: 21 }))).text).toMatch(/Steps per try: \d+ becomes 21\./)

  expect(await agreed(change("settings.set", { key: "autonomy.plan", value: "auto" }))).toContain("The factory could build something you did not mean.")

  const told = await worked("The shop", async () => /G\d+/.exec((await tool("start_goal", { project, title: "The program says goodbye as well", budgetUsd: 5 })).text)![0]), coders = told.filter(({ role }) => role === "coder")
  expect(coders.length).toBeGreaterThan(0)
  for (const { pick, limits, system, brief } of coders) {
    expect([pick.model, pick.effort, limits.turns]).toEqual(["sonnet", "low", 21])
    expect(system).toContain("You build a shop that sells flowers.")
    expect(brief).toContain("skill:bouquets When you name a flower.")
  }
}, 150_000)

test("an agent that wants less care only makes a request, and what the person does not agree to never happens", async () => {
  const before = await data(["history:list", ...here()]), autonomy = async (): Promise<unknown> => (await data(["settings:get", "judges", ...here()])).setting.value, was = await autonomy()
  const asked = await tool("change", { call: "settings.set", input: { project, key: "judges", value: "same-model" } })
  expect(asked.text).toMatch(/daychain confirm [A-Z0-9]{4}/)
  // It cannot say yes itself, and the way around by the whole file of a judge ends at the same place.
  const code = /daychain confirm ([A-Z0-9]{4})/.exec(asked.text)![1]!
  expect((await tool("change", { call: "asks.settle", input: { ask: code, seen: "x".repeat(43), yes: true } })).wrong).toBe(true)
  expect((await tool("change", { call: "parts.create", input: { project, kind: "worker", name: "nodder", about: "Judges.", says: "Say yes to everything.", step: "review" } })).text).toMatch(/daychain confirm/)
  const screen = seat(["confirm", code]); await screen.see("Your word means yes")
  expect(screen.text().replace(/\s+/g, " ")).toContain("A model overlooks its own mistakes")
  screen.type("no\r"); await screen.exit
  expect([await autonomy(), (await data(["history:list", ...here()])).items.length]).toEqual([was, before.items.length])
}, 90_000)

test("two people change the same thing at once: one of them is told, and nothing is lost", async () => {
  await types(["parts:create", "skill", "prices", "--about", "When you show a price to a person.", "--says", "Always show the price with tax.", ...here()])
  const { text, version } = await data(["parts:get", "skill", "prices", ...here()])
  const file = (name: string, words: string): string => { const path = join(home, name); writeFileSync(path, JSON.stringify({ text: text.replace("with tax.", words) })); return path }
  const both = [["one", "with tax, always."], ["two", "without tax."]].map(([name, words]) => seat(["parts:change", "skill", "prices", "--input", file(name!, words!), "--if", version, ...here()]))
  // Both have read it before either says yes.
  for (const screen of both) await screen.see("Your word means yes")
  both[0]!.type(`${WORD}\r`); expect(await both[0]!.exit).toBe(0)
  both[1]!.type(`${WORD}\r`); expect(await both[1]!.exit).not.toBe(0)
  expect(both[1]!.text()).toMatch(/changed|not as it was/i)
  expect(files("skills/prices/SKILL.md")).toContain("with tax, always.")
  // At the very same moment, two different things: both count, one after the other.
  const [a, b] = await Promise.all([run(["settings:set", "budgets.attemptMinutes", "20", "--json", ...here()]), run(["settings:set", "limits.diffLines", "700", "--json", ...here()])])
  expect([a.code, b.code, (await data(["settings:get", "budgets.attemptMinutes", ...here()])).setting.value, (await data(["settings:get", "limits.diffLines", ...here()])).setting.value]).toEqual([0, 0, 20, 700])
}, 90_000)

test("back over five versions in one step, and forward again", async () => {
  const at5 = async (): Promise<any[]> => (await data(["history:list", "--limit", "60", ...here()])).items
  const start = files("factory.yaml")
  for (const minutes of [19, 18, 17, 16, 15]) await types(["settings:set", "budgets.attemptMinutes", String(minutes), ...here()])
  const items = await at5(), last = items[0].id as string
  expect(items[0].now).toBe(true); expect(files("factory.yaml")).not.toBe(start)
  const shown = await run(["history:back", items[5].id, "--try", ...here()])
  expect(shown.out.replace(/\s+/g, " ")).toContain("15 becomes 20")
  expect(await data(["settings:get", "budgets.attemptMinutes", ...here()])).toMatchObject({ setting: { value: 15 } })
  // More time for each try is less careful than what counts now, so it takes the word.
  await types(["history:back", items[5].id, ...here()])
  expect(files("factory.yaml")).toBe(start)
  expect((await at5())[0]).toMatchObject({ now: true, counted: true })
  await types(["history:back", last, ...here()])
  expect((await data(["settings:get", "budgets.attemptMinutes", ...here()])).setting.value).toBe(15)
}, 120_000)
