// A person connects two services in a terminal, one that speaks MCP and one with a plain HTTP interface, gives one role two tools of the first, and the
// agents of a goal use them. What changes something there waits until a person says yes on the command line, and then goes out once. The service, the
// engine, the vault, the command and the lines between them are the real ones. The models play a part, and the services stand on this computer.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { registry } from "../../extend/bin/stage"
import { served, words } from "../../extend/test/connect/servers"
import { answers, harness, type Harness, until } from "../../server/test/service.harness"
import { engineFolder } from "../../server/src/engines"
import { openStore } from "../../server/src/store"
import { open, type Screen } from "../../cli/test/screen"
import { resolve } from "../../factory/src/index"
import { program, throwaway } from "./help"

const line = join(import.meta.dir, "line.ts"), WORD = "seven yellow boats sail", KEY = "made-up-key-4711", MCP_KEY = "made-up-garden-0815", { home, env, done } = throwaway(), folder = join(home, "greeter"), at = env["DAYCHAIN_HOME"]!
type Ran = { out: string; err: string; code: number; json(): any }
let it: Harness, project = "", garden: ReturnType<typeof Bun.serve>, house: ReturnType<typeof registry>
const said: { name: string; arguments: any }[] = [], plants = served("new", {
  tools: [
    { name: "find_plants", description: "Finds plants by a word.", inputSchema: { type: "object", properties: { words: { type: "string" } }, required: ["words"], additionalProperties: false }, annotations: { readOnlyHint: true } },
    { name: "water", description: "Waters one bed.", inputSchema: { type: "object", properties: { bed: { type: "string" } }, required: ["bed"], additionalProperties: false } },
    { name: "cut", description: "Cuts everything down.", inputSchema: { type: "object" }, annotations: { destructiveHint: true } },
  ],
  call: ({ name, arguments: args }) => { said.push({ name, arguments: args }); return words(name === "water" ? `The bed ${args.bed} is wet.` : "rose, tulip") },
  every: request => (request.headers.get("authorization") === `Bearer ${MCP_KEY}` ? undefined : Response.json({ error: "who are you?" }, { status: 401, headers: { "www-authenticate": "Bearer" } })),
})

const run = async (args: string[], o: { input?: string } = {}): Promise<Ran> => {
  const child = Bun.spawn([process.execPath, line, ...args], { cwd: folder, env: env as Record<string, string>, stdin: o.input === undefined ? "ignore" : new Blob([o.input]), stdout: "pipe", stderr: "pipe", timeout: 40_000 })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { out, err, code, json: () => JSON.parse(out) }
}
const seat = (args: string[]): Screen => open(["script", "-q", "/dev/null", process.execPath, line, ...args], { cwd: folder, env: env as Record<string, string>, columns: 140, rows: 90 })
/** What a person types: an answer to each of these questions, and their word at the end. Gives everything they saw. */
async function types(args: string[], ...steps: [string, string][]): Promise<string> {
  const screen = seat(args)
  for (const [question, typed] of steps) { await screen.see(question); screen.type(`${typed}\r`) }
  if (await Promise.race([screen.see("Your word means yes").then(() => true), screen.exit.then(() => false)])) screen.type(`${WORD}\r`)
  const code = await screen.exit
  if (code !== 0) throw new Error(`daychain ${args.join(" ")} ended with ${code}:\n${screen.text()}`)
  return screen.text().replace(/\s+/g, " ")
}
const data = async (args: string[]): Promise<any> => { const got = await run([...args, "--json"]); if (got.code !== 0) throw new Error(`daychain ${args.join(" ")}: ${got.out}${got.err}`); return got.json().data }
const here = (): string[] => ["--project", project]
const state = (): string => engineFolder(at, it.service.projects.factory(project)!.factory.id!, it.service.projects.part(project)!.id)
const heard = (): { name: string; text: string }[] => { const file = join(state(), "heard.jsonl"); return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map(text => JSON.parse(text)) : [] }

beforeAll(async () => {
  mkdirSync(at, { recursive: true, mode: 0o700 }); mkdirSync(folder, { recursive: true })
  garden = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: plants.serve }); house = registry(KEY)
  const store = openStore(join(at, "control.db")); store.set("owner", "Anna"); store.close()
  writeFileSync(join(at, "config.json"), JSON.stringify({ inside: [house.url, `http://127.0.0.1:${garden.port}`] }))
  it = harness({ home: at, createApi: undefined, engineCommand: [process.execPath, join(import.meta.dir, "trial/own.ts")] } as Parameters<typeof harness>[0])
  await it.service.up
  it.service.people.signInHere(join(home, "here.token"), "on")
  const owner = (await it.call("people.list" as never, {} as never) as { items: { id: string; role: string }[] }).items.find(({ role }) => role === "owner")!.id
  for (let i = 0; i < 6; i++) writeFileSync(join(home, `token-${i}`), it.service.people.book.addDevice(owner, { name: `Command line ${i}`, surface: "cli" as never, way: "here", login: null }, null).token)
  program(home, "daychaind", `for f in "${home}"/token-*; do cat "$f"; rm "$f"; exit 0; done; exit 1`)
  program(home, "daychain", `exec "${process.execPath}" "${line}" "$@"`)
  env["DAYCHAIN_SERVICE"] = join(home, "bin/daychaind"); env["DAYCHAIN_COMMAND"] = join(home, "bin/daychain")
  await types(["proofs:add", "word", "My word"], ["A new word", WORD], ["The same again", WORD])
  const job = (await run(["projects:create", "Greeter", "--starter", "none", "--json"])).json().job.id as string
  project = (await until(async () => { const now = await data(["jobs:get", job]); return now.state === "running" ? null : now }, "The project")).result.project
  const { about, preset, dayUsd, maker, judge } = answers(project)
  await types(["projects:setup", "--about", about, "--preset", preset, "--day-usd", String(dayUsd), "--maker", maker, "--judge", judge, ...here()])
  await types(["settings:set", `local/${project}/checks/test`, '["check","test"]', ...here()])
  await types(["settings:set", "autonomy.plan", "auto", ...here()])
  await types(["approvals:give", ...here()])
  await it.up(project)
}, 120_000)
afterAll(async () => { await it?.service.stop(); await garden?.stop(true); await house?.stop(); done() }, 30_000)

/** The version that was agreed to last is the one the engine works by. */
async function follows(): Promise<void> {
  const { inForce } = await resolve({ tree: join(at, "projects", project, ".daychain"), home: at }), by = join(state(), "works-by")
  await until(() => existsSync(by) && readFileSync(by, "utf8") === inForce!.digest, "The new version")
}
const goal = async (title: string): Promise<string> => (await data(["goals:create", title, "--budget-usd", "5", ...here()])).id
const ends = (id: string) => until(async () => (await data(["goals:get", id, ...here()])).goal.state === "done", `The goal ${id}`, 60_000)
const asked = async (): Promise<any> => (await data(["questions:list", ...here()])).items.find((one: any) => one.card && !one.answered)

/** One tool of the server of Daychain, called the way an app like Claude Desktop does it. */
const rpc = (id: number, method: string, params: object): string => `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`
const hello = rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "my-agent", version: "1" } }) + `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`
const tool = async (name: string, input: object): Promise<{ wrong: boolean; text: string; data: any }> => {
  const { out } = await run(["mcp", "--as", "my-agent"], { input: hello + rpc(2, "tools/call", { name, arguments: input }) }), { result } = out.trim().split("\n").map(text => JSON.parse(text) as any).find(({ id }) => id === 2)
  return { wrong: result.isError ?? false, text: result.content.map(({ text }: { text: string }) => text).join("\n"), data: result.structuredContent }
}
const change = (call: string, input: object, more: object = {}) => tool("change", { call, input: { project, ...input }, ...more })
/** What an agent asked for, and a person agrees to at their own terminal. Gives what they read there. */
async function agreed(call: string, input: object): Promise<string> {
  const got = await change(call, input), code = /daychain confirm ([A-Z0-9]{4})/.exec(got.text)?.[1]
  if (!code) throw new Error(`Nobody was asked: ${got.text}`)
  return types(["confirm", code])
}

test("a person connects a service that speaks MCP: they see what it is, give the key, choose, and say yes to exactly that", async () => {
  const text = await types(["connectors:add", `http://127.0.0.1:${garden.port}/mcp`, "--name", "garden", "--secret", "GARDEN", "--roles", "coder", ...here()], ["The value of GARDEN", MCP_KEY], ["Enter stops", "find_plants=read, water"])
  expect(text).toContain("It is kept in the vault, and goes only to 127.0.0.1.")
  expect(text).toContain("Agents may change something, and you see each time what it is, with: \"water\" at garden.")
  expect(text).not.toContain(MCP_KEY)
  expect((await data(["connectors:list", ...here()])).items).toMatchObject([{ id: "garden", state: "ready", secrets: ["GARDEN"], tools: [{ name: "find_plants", rule: "read", roles: ["coder"] }, { name: "water", rule: "ask", roles: ["coder"] }] }])
  expect(said).toEqual([])
}, 90_000)

test("one with a plain HTTP interface at an address of their own: Daychain's functions are used there, and those that only read are on", async () => {
  const text = await types(["connectors:add", `${house.url}/npm`, "--like", "npm", "--name", "house", "--secret", "HOUSE", ...here()], ["The value of HOUSE", KEY], ["Enter takes", ""])
  expect(text).not.toContain(KEY)
  expect((await data(["connectors:list", ...here()])).items.map(({ id, state }: any) => [id, state])).toEqual([["garden", "ready"], ["house", "ready"]])
  expect((await data(["connectors:test", "garden", ...here()])).state).toBe("ready")
  // What was typed is in the vault, and nobody is told it again.
  const keys = await run(["key:list", ...here(), "--json"])
  expect(keys.json().data.items.map(({ name }: any) => name).sort()).toEqual(["GARDEN", "HOUSE"])
  expect(keys.out).not.toMatch(new RegExp(`${KEY}|${MCP_KEY}`))
}, 90_000)

test("an agent looks something up in both, and what changes something waits for a yes on the command line and goes out once", async () => {
  await follows()
  said.length = 0; house.got.length = 0
  writeFileSync(join(state(), "calls.json"), JSON.stringify([{ name: "garden.find_plants", args: { words: "red" } }, { name: "house.get_package", args: { name: "plant-names" } }, { name: "garden.water", args: { bed: "7" } }]))
  const id = await goal("The program greets people"), question = await until(asked, "The question")
  expect(heard()).toMatchObject([{ name: "garden.find_plants", text: expect.stringContaining("rose, tulip") }, { name: "house.get_package", text: expect.stringContaining("Latin names of garden plants.") }, { name: "garden.water" }])
  expect(said).toEqual([{ name: "find_plants", arguments: { words: "red" } }])
  expect(house.got.every(({ right }) => right)).toBe(true)
  expect(question).toMatchObject({ needs: "owner", waitsOn: "an owner", card: { needs: "owner", answers: [{ key: "yes" }, { key: "no" }] } })
  expect(JSON.stringify(question.card.shows)).toContain("7")
  const text = await types(["answer", question.id, "yes", ...here()])
  expect(text).toContain("7")
  await until(() => said.length === 2, "The call")
  await ends(id)
  expect(said).toEqual([{ name: "find_plants", arguments: { words: "red" } }, { name: "water", arguments: { bed: "7" } }])
  const { items } = await data(["connectors:calls", ...here()])
  expect(items).toHaveLength(3)
  expect(items[0]).toMatchObject({ connector: "garden", tool: "water", ok: true })
}, 150_000)

test("an outside agent connects one too, and only what a person said yes to at their terminal is there", async () => {
  const code = /daychain confirm ([A-Z0-9]{4})/.exec((await tool("status", {})).text)![1]!
  await types(["confirm", code])
  const own = (await data(["programs:list"])).items.find((one: { state: string }) => one.state !== "ended")
  for (const call of ["connectors.look", "connectors.add", "connectors.allow", "connectors.remove", "secrets.prepare"]) await types(["programs:give", own.id, call])
  const input = { connector: `http://127.0.0.1:${garden.port}/mcp`, name: "shed", secret: "GARDEN", tools: { find_plants: "read" }, roles: ["planner"] }
  expect((await data(["connectors:list", ...here()])).items).toHaveLength(2)
  // It may not have a key sent to an address that nobody agreed to, even at the same service.
  const refused = await change("connectors.add", { ...input, connector: `http://127.0.0.1:${garden.port}/elsewhere` }), before = said.length
  expect(refused).toMatchObject({ wrong: true, text: expect.stringContaining("goes there only when a person asks") })
  expect(await agreed("connectors.add", input)).toContain("shed")
  expect(said).toHaveLength(before)
  expect((await data(["connectors:list", ...here()])).items.find(({ id }: any) => id === "shed")).toMatchObject({ state: "ready", tools: [{ name: "find_plants", rule: "read", roles: ["planner"] }] })
  // Of a secret it can say that one is needed, and what for. It never has a value.
  const prepared = await change("secrets.prepare", { name: "LATER", about: "For the greenhouse", hosts: ["greenhouse.example.com"] })
  expect(prepared.wrong).toBe(false)
  expect((await data(["key:list", ...here()])).items.find(({ name }: any) => name === "LATER")).toMatchObject({ state: "missing" })
  expect((await run(["doctor", "--json"])).json().data.findings).toContainEqual({ about: "Key LATER", state: "advice", says: "It has no value yet. It is for: For the greenhouse", fix: "Put it in with: daychain key:add LATER" })
  expect((await change("secrets.set", { name: "LATER", value: "made-up-by-the-agent" })).wrong).toBe(true)
  // Taking something away needs nobody. The key is said to stay, because the other one uses it too.
  expect(await change("connectors.remove", { connector: "shed" })).toMatchObject({ wrong: false, text: expect.stringContaining("The key GARDEN stays in the vault, because garden uses it too") })
  expect((await data(["connectors:list", ...here()])).items.map(({ id }: any) => id)).toEqual(["garden", "house"])
}, 150_000)

test("none of the keys stands anywhere outside the vault: no file, no answer, no line of a program", async () => {
  const inside: string[] = [], walk = (folder: string): void => { for (const name of readdirSync(folder)) { const path = join(folder, name), is = lstatSync(path); if (is.isDirectory()) walk(path); else if (is.isFile() && [KEY, MCP_KEY].some(key => readFileSync(path).includes(key))) inside.push(path) } }
  walk(home)
  expect(inside).toEqual([])
  const lines = await new Response(Bun.spawn(["ps", "-axww", "-o", "command="], { stdout: "pipe" }).stdout).text()
  for (const key of [KEY, MCP_KEY]) expect(lines).not.toContain(key)
}, 30_000)
