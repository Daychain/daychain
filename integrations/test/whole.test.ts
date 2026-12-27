// The command line and the tools against the service itself, with a real engine whose models are scripted: what an outside program goes through
// from being let in to work that is done, and what a person does at the terminal beside it.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { finish, GOOD } from "../../engine/test/engine/support"
import { bundleOf } from "../../server/src/projects/git"
import { GREETER, startStand, type Inner } from "../../api/test/stand"
import { all, commandName, isBuilt } from "../../api/operations"
import { open, type Screen } from "../../cli/test/screen"
import { program, throwaway } from "./help"

const line = join(import.meta.dir, "line.ts"), { home, env, done } = throwaway(), folder = join(home, "greeter")
/** Coders wait for this before they begin. And from then on a tester wants one line more. */
let busy: Promise<void> = Promise.resolve(), byHand = false
let stand: Inner, door: { stop(now: boolean): unknown }
beforeAll(async () => {
  // The rooms belong to the service, and the stand has none of its own. An empty list is an answer.
  // The finished work is the service's to give, from the repository of the project. Here that is the one that the engine works in.
  const result = async ({ branch, have = [] }: { branch?: string; have?: string[] }) => {
    const file = join(home, `${crypto.randomUUID()}.bundle`), data = await bundleOf(stand.world!.bench.repo, branch ?? "agents", have, file)
    if (typeof data === "string") throw new Error(data)
    const bytes = new Uint8Array(await Bun.file(file).arrayBuffer())
    return { data, file: { got: "file", type: "application/x-git-bundle", bytes: bytes.length, sha256: new Bun.CryptoHasher("sha256").update(bytes).digest("hex"), fields: data, body: new Response(bytes).body! } }
  }
  stand = await startStand({ engine: { cast: {
    async tester(seat) {
      if (!byHand) return GOOD.tester(seat)
      const { paths, testPaths } = stand.world!.engine.read.task(seat.task!)!.spec
      await seat.call("write", { path: testPaths[0], content: `${stand.world!.bench.git("show", `agents:${testPaths[0]}`)}\nexpect ${paths[0]} note = by hand\n` })
      await finish(seat, "I wrote down one more line.")
    },
    async coder(seat) { await busy; await GOOD.coder(seat) },
  } }, more: { "channels.list": { run: async () => ({ items: [], next: null, mark: null }) }, "projects.result": { run: result } } as never })
  const state = env["DAYCHAIN_HOME"]!
  mkdirSync(state, { recursive: true, mode: 0o700 }); mkdirSync(join(folder, ".git"), { recursive: true })
  door = Bun.serve({ unix: join(state, "door.sock"), idleTimeout: 0, async fetch(request: Request) {
    if (new URL(request.url).pathname === "/api/health") return Response.json({ ok: true })
    return await stand.api.fetch(request, { from: "", here: true, surface: "command", timeout() {} }) ?? new Response("Not one of ours.", { status: 404 })
  } } as unknown as Parameters<typeof Bun.serve>[0])
  // What `daychaind token new` does: a new device of the owner for whoever can read the state folder.
  for (let i = 0; i < 4; i++) writeFileSync(join(home, `token-${i}`), stand.people.book.addDevice(stand.ids.owner, { name: `Command line ${i}`, surface: "cli" as never, way: "here", login: null }, null).token)
  program(home, "daychaind", `for f in "${home}"/token-*; do cat "$f"; rm "$f"; exit 0; done; exit 1`)
  program(home, "daychain", `exec "${process.execPath}" "${line}" "$@"`)
  env["DAYCHAIN_SERVICE"] = join(home, "bin/daychaind"); env["DAYCHAIN_COMMAND"] = join(home, "bin/daychain")
}, 60_000)
afterAll(async () => { door?.stop(true); await stand?.stop(); done() }, 30_000)

const run = async (args: string[], o: { in?: string; input?: string; env?: Record<string, string>; ms?: number } = {}) => {
  const child = Bun.spawn([process.execPath, line, ...args], { cwd: o.in ?? folder, env: { ...env, ...o.env } as Record<string, string>, stdin: o.input === undefined ? "ignore" : new Blob([o.input]), stdout: "pipe", stderr: "pipe", timeout: o.ms ?? 30_000 })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { out, err, code, json: () => JSON.parse(out) as any }
}
const seat = (args: string[]): Screen => open(["script", "-q", "/dev/null", process.execPath, line, ...args], { cwd: folder, env: env as Record<string, string>, columns: 120, rows: 60 })
const rpc = (id: number, method: string, params: object = {}): string => `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`
const hello = rpc(1, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "my-agent", version: "1.0" } }) + `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`
const tool = async (name: string, input: object) => { const { out } = await run(["mcp", "--as", "my-agent"], { input: hello + rpc(2, "tools/call", { name, arguments: input }) }); return out.trim().split("\n").map(text => JSON.parse(text) as { id: number; result: { isError?: boolean; content: { text: string }[]; structuredContent?: any } }).find(it => it.id === 2)!.result }

describe("with the service itself", () => {
  test("a person looks: every reading command that takes nothing works", async () => {
    const reading = all.filter(([, it]) => isBuilt(it) && it.effect === "reads" && it.http && it.gives === "data" && !it.in.required?.some(field => field !== "project")), wrong: string[] = []
    for (const [name, it] of reading) {
      const got = await run([commandName(name), ...(it.in.properties?.["project"] ? ["--project", GREETER] : []), "--json"])
      let answer: any
      try { answer = got.json() } catch { wrong.push(`${name}: no JSON, ${got.code}, ${got.err.slice(0, 200)} ${got.out.slice(0, 200)}`); continue }
      // The stand has no part for chats and none for proposals, and says so.
      if (got.code !== 0 && answer.error?.code !== "not-built") wrong.push(`${name}: ${got.code} ${JSON.stringify(answer.error)}`)
    }
    expect(reading.length).toBeGreaterThan(25)
    expect(wrong).toEqual([])
  }, 170_000)
  test("an agent asks to be let in, a person says yes with the word, and it sees the factory", async () => {
    const first = await tool("status", {}), code = /daychain confirm ([A-Z0-9]{4})/.exec(first.content[0]!.text)?.[1]
    expect([first.isError, code]).toEqual([true, expect.any(String)])
    const screen = seat(["confirm", code!])
    await screen.see("Your word means yes"); screen.type(`${stand.word}\r`)
    expect([await screen.exit, screen.text()]).toEqual([0, expect.stringContaining("Done.")])
    const now = await tool("status", {})
    expect([now.isError ?? false, now.content[0]!.text]).toEqual([false, expect.any(String)])
  }, 60_000)
  test("it starts a goal, and the record says who it was", async () => {
    const made = await tool("start_goal", { project: GREETER, title: "The greeting has an exclamation mark", budgetUsd: 2 })
    expect([made.isError ?? false, made.content[0]!.text]).toEqual([false, expect.stringContaining("G1")])
    const goal = (await run(["goals:get", "G1", "--project", GREETER, "--json"])).json()
    expect(goal).toMatchObject({ ok: true, project: GREETER })
    const records = JSON.stringify((await run(["records:list", "--json"])).json())
    expect(records).toContain("goals.create"); expect(records).toContain("my-agent")
    const waited = await run(["wait", "G1", "--project", GREETER, "--at-most", "1s", "--json"])
    expect([0, 1, 3, 4]).toContain(waited.code)
  }, 60_000)
  test("a person looks closer: why a task waits, what an agent was told, two tries, a settled question and what it cost", async () => {
    const { read } = stand.world!.engine
    for (const end = Date.now() + 20_000; read.goal("G1")!.state !== "done";) { if (Date.now() > end) throw new Error(`G1 is ${read.goal("G1")!.state}.`); await Bun.sleep(50) }
    const coder = String(read.attemptsOf("T1").find(attempt => attempt.role === "coder")!.id), at = ["--project", GREETER], json = async (args: string[]) => { const got = await run([...args, ...at, "--json"]); if (got.code !== 0) throw new Error(`${args.join(" ")}: ${got.out}${got.err}`); return got.json().data }
    const { ok: _, id } = await stand.world!.engine.run({ kind: "memory.write", doc: { kind: "note", title: "Bells", body: "They ring.", scope: [], evidence: [], supersedes: null } }, `person:${stand.ids.owner}`)
    expect(await json(["tasks:why", "T1"])).toMatchObject({ says: expect.stringContaining("T1 is merged.") })
    expect((await json(["attempts:brief", coder])).parts.length).toBeGreaterThan(1)
    expect((await json(["attempts:compare", coder, coder])).diff.files).toEqual([])
    expect(await json(["memory:get", id!])).toMatchObject({ note: { title: "Bells" }, earlier: [] })
    expect((await json(["spending:split", "task"])).parts.map((part: { by: string }) => part.by)).toContainEqual(expect.stringMatching(/^T1 /))
    // In words as well, which is what a person sees.
    const words = await run(["tasks:why", "T1", ...at])
    expect([words.code, words.out]).toEqual([0, expect.stringContaining("T1 is merged.")])
  }, 60_000)
  test("connect lets a program in, checks it with its own sign-in, and removes it again", async () => {
    const settings = join(home, ".config/zed/settings.json")
    await Bun.write(settings, "{\n  \"theme\": \"One Dark\"\n}\n"); program(home, "zed", "echo 'Zed 1.0.0'")
    const screen = seat(["connect", "zed", "--only", GREETER, "--usd-per-day", "3", "--days", "30"])
    await screen.see("Do this?"); screen.type("\r")
    await screen.see("Your word means yes"); screen.type(`${stand.word}\r`)
    expect([await screen.exit, screen.text()]).toEqual([0, expect.stringContaining("the factory answers it")])
    const found = (await run(["programs:list", "--json"])).json().data.items.find((it: { grant: { limits: { usdPerDay: number } } }) => it.grant.limits.usdPerDay === 3)
    expect(found.grant.projects).toEqual([GREETER])
    expect((await run(["connect", "zed", "--remove", "--yes"])).code).toBe(0)
    expect(readFileSync(settings, "utf8")).toBe("{\n  \"theme\": \"One Dark\"\n}\n")
    expect((await run(["programs:list", "--json"])).json().data.items.find((it: { id: string }) => it.id === found.id)?.state ?? "ended").toBe("ended")
  }, 60_000)
  test("follow says what happens while it happens", async () => {
    const child = Bun.spawn([process.execPath, line, "follow", "--project", GREETER, "--json"], { cwd: folder, env: env as Record<string, string>, stdin: "ignore", stdout: "pipe", stderr: "ignore" })
    let heard = ""
    void (async () => { const decoder = new TextDecoder(); for await (const part of child.stdout) heard += decoder.decode(part) })()
    try {
      await Bun.sleep(1_500)
      expect((await run(["goals:create", "The greeting is polite", "--budget-usd", "2", "--project", GREETER, "--json"])).code).toBe(0)
      for (let tries = 0; tries < 100 && !heard.includes("goal."); tries++) await Bun.sleep(100)
      expect(heard).toContain("goal."); for (const text of heard.trim().split("\n")) expect(JSON.parse(text)).toHaveProperty("says")
    } finally { child.kill("SIGINT"); await child.exited }
  }, 60_000)
  test("what came after a place in the record, without gaps and without anything twice", async () => {
    const seen: string[] = []
    let mark = (await run(["programs:list", "--json"])).json().mark as string | undefined
    expect(mark).toBeString()
    for (const title of ["One more", "And another", "And the last"]) expect((await run(["goals:create", title, "--budget-usd", "1", "--project", GREETER])).code).toBe(0)
    for (let more = true; more; ) { const got = (await run(["events:since", "--mark", mark!, "--limit", "3", "--json"])).json(), { data } = got; expect(got.error).toBeNull(); seen.push(...data.items.map((it: { mark: string }) => it.mark)); more = data.items.length === 3; mark = data.mark }
    expect([seen.length > 0, new Set(seen).size]).toEqual([true, seen.length])
  }, 60_000)
  test("a person takes a task from an agent, has its branch in their own repository, and gives it back", async () => {
    // The goals of the tests before are over first. A coder of one of those would wait here as well, and when they have both places of the engine, the new
    // goal never gets one. On a busy machine they are still at work at this point.
    for (const { id } of stand.world!.engine.read.goals()) await stand.world!.ended(id)
    let go = (): void => {}
    busy = new Promise(done => { go = done }); byHand = true
    const mine = join(home, "mine"), git = (...args: string[]): string => { const ran = Bun.spawnSync(["git", ...args], { cwd: mine, env: { ...env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "Anna", GIT_AUTHOR_EMAIL: "a@example.com", GIT_COMMITTER_NAME: "Anna", GIT_COMMITTER_EMAIL: "a@example.com" } as Record<string, string> }); if (!ran.success) throw new Error(`git ${args.join(" ")}: ${ran.stderr}`); return String(ran.stdout).trim() }
    mkdirSync(mine); git("clone", "-q", stand.world!.bench.repo, ".")
    const goal = (await run(["goals:create", "Greet them by hand", "--budget-usd", "3", "--project", GREETER, "--json"])).json().data.id as string, { read } = stand.world!.engine
    await stand.world!.until("an agent works on it", () => read.tasks(goal).some(task => read.leaseOf(task.id)?.stage === "code"), 20_000)
    const piece = read.tasks(goal).find(task => read.leaseOf(task.id)?.stage === "code")!.id, path = read.task(piece)!.spec.paths[0]!
    const taken = await run(["work:take", piece, "--hours", "2", "--project", GREETER], { in: mine })
    expect([taken.code, taken.err]).toEqual([0, expect.any(String)]); expect(taken.out + taken.err).toContain(`git switch daychain-${piece}`)
    expect(git("rev-parse", `daychain-${piece}`)).toBe(read.taken().find(one => one.piece === piece)!.commit)
    git("switch", "-q", `daychain-${piece}`)
    writeFileSync(join(mine, path), `${git("show", `HEAD:${path}`)}\nnote = by hand\n`)
    const back = await run(["work:return", piece, "--text", "Done at my desk.", "--project", GREETER], { in: mine })
    expect([back.code, back.out + back.err]).toEqual([0, expect.stringContaining("checked and reviewed")])
    expect(read.taken().filter(one => one.piece === piece)).toEqual([])
    expect(read.change(piece, "code")!.patch.text).toContain("+note = by hand")
    go()
  }, 180_000)
})
