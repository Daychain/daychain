// The engines of all projects, as real processes of a stand-in: who is started, what each is given, and what is left when something ends.

import { afterAll, afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { ResolvedFactory } from "../../factory/src/contract"
import { loadConfig } from "../src/config"
import { type EngineOf, type Engines, engineDoor, engineFolder, openEngines, poolOf } from "../src/engines/index"
import { failing, type Try } from "../src/engines/failing"
import { keyRing } from "../src/engines/keys"
import { modelPrograms } from "../src/engines/programs"
import { NotYet } from "../src/engines/run"
import { openLog } from "../src/log"
import { openServiceDb } from "../src/projects/db"
import { openSettings } from "../src/settings/index"
import { openTroubles } from "../src/trouble"
import { removeTempDirs, tempDir } from "./helpers"

const KEY = "made-up-value-for-a-test-0001", OTHER = "made-up-value-for-a-test-0002", SCRIPT = join(import.meta.dir, "stand-in/engine.ts")
const pace = { look: 15, pauses: [30, 60], healthy: 60_000, silent: 100, first: 5_000, dead: 150, stop: 2_000 }
const open: Engines[] = []
afterEach(async () => { for (const engines of open.splice(0)) await engines.close() })
afterAll(removeTempDirs)

const factory = (digest: string, key: string | null = "ACME_MODELS") => ({
  digest: `sha256:${digest}`, providers: {},
  projects: ["a/shop", "a/blog"].map(id => ({ id, path: "/nowhere", profile: { roles: { coder: [{ harness: "pi", provider: "acme", model: "m", effort: "" }] }, providers: { acme: { speaks: "openai", url: "https://models.example.com", key } }, recipe: { secrets: id === "a/blog" ? ["MAIL_TEST"] : [] } } })),
}) as unknown as ResolvedFactory
const of = (id: "shop" | "blog", digest = "1", key: string | null = "ACME_MODELS"): EngineOf => ({ id, name: id === "shop" ? "Garden shop" : "Blog", tree: "/nowhere/.daychain", part: `a/${id}`, factory: { id: "f1", approved: factory(digest, key) } })

function setUp(o: { given?: Record<string, string>; vault?: Parameters<typeof keyRing>[0]["vault"]; prepare?: Parameters<typeof openEngines>[0]["prepare"]; zone?: string } = {}) {
  const home = tempDir(), db = openServiceDb(":memory:"), log = openLog({ db }), troubles = openTroubles({ db }), given: Record<string, string | undefined> = { ...process.env, ACME_MODELS: KEY, MAIL_TEST: OTHER, UNRELATED_SECRET: "nobody asked for this one", ...o.given }
  const settings = openSettings({ ...loadConfig({ DAYCHAIN_HOME: home }), zone: "Asia/Tokyo" })
  const programs = modelPrograms({ home, env: given }), engines = openEngines({ home, settings, log, troubles, keys: keyRing({ vault: o.vault ?? (() => null), env: given, hide: log.hide }), programs, command: [process.execPath, SCRIPT], pace, ...(o.prepare ? { prepare: o.prepare } : {}) })
  open.push(engines)
  const folder = (id: string) => engineFolder(home, "f1", `a/${id}`)
  const said = (id: string): any[] => (existsSync(join(folder(id), "said.jsonl")) ? readFileSync(join(folder(id), "said.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line)) : [])
  return { home, db, log, troubles, settings, programs, engines, given, said, folder, does(id: string, words: string) { mkdirSync(folder(id), { recursive: true }); writeFileSync(join(folder(id), "do"), words) } }
}
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
async function until(check: () => unknown, ms = 8_000): Promise<void> { for (const end = Date.now() + ms; !check(); ) { if (Date.now() > end) throw new Error("It did not happen in time."); await Bun.sleep(10) } }

test("each project has one engine, with its folder, its socket and one pool for the memory", async () => {
  const it = setUp()
  it.engines.want([of("shop"), of("blog")])
  it.engines.want([of("shop"), of("blog")])
  await until(() => ["shop", "blog"].every(id => it.engines.view(id)?.is === "up"))
  const starts = it.said("shop").filter(line => line.start)
  expect(starts).toHaveLength(1)
  const { start } = starts[0]
  expect(start).toEqual(["/nowhere/.daychain", "--project", "a/shop", "--home", it.home, "--state", it.folder("shop"), "--socket", engineDoor(it.home, "f1", "a/shop"), "--zone", "Asia/Tokyo", "--pool", poolOf(it.home)])
  expect(it.said("blog").find(line => line.start).start.at(-1)).toBe(poolOf(it.home))
  expect(it.engines.view("shop")).toMatchObject({ failures: 0, snapshot: { name: "a/shop" } })
  // Only what somebody said himself is passed on. Otherwise each engine takes the same part of what Docker has.
  it.settings.change({ computersMb: 2_048 })
  await it.engines.again("shop")
  await until(() => it.engines.view("shop")?.is === "up")
  expect(it.said("shop").findLast(line => line.start).start.slice(-2)).toEqual(["--computers-mb", "2048"])
})

test("keys go over standard input, only those that this project uses, and are nowhere else", async () => {
  const it = setUp()
  it.does("shop", "tell")
  it.engines.want([of("shop"), of("blog")])
  await until(() => it.said("shop").some(line => line.keys) && it.said("blog").some(line => line.keys))
  expect(it.said("shop").find(line => line.keys).keys).toEqual({ ACME_MODELS: KEY.length })
  expect(it.said("blog").find(line => line.keys).keys).toEqual({ ACME_MODELS: KEY.length, MAIL_TEST: OTHER.length })
  await until(() => it.log.read({ limit: 50, find: "The key is" }).items.length)
  const begun = JSON.stringify(it.said("shop").find(line => line.start)), pid = it.engines.view("shop")!.pid!
  for (const secret of [KEY, OTHER, "nobody asked for this one"]) {
    expect(begun).not.toContain(secret)
    expect(Bun.spawnSync(["ps", "eww", "-o", "command=", "-p", String(pid)]).stdout.toString()).not.toContain(secret)
    expect(Bun.spawnSync(["grep", "-rlF", secret, it.home]).stdout.toString()).toBe("")
    expect(JSON.stringify(it.db.query("SELECT * FROM line").all())).not.toContain(secret)
  }

  // A new value reaches it without a new start.
  it.given["ACME_MODELS"] = `${KEY}-and-longer`
  await it.engines.keysChanged()
  await until(() => it.said("shop").filter(line => line.keys).length === 2)
  expect(it.said("shop").findLast(line => line.keys).keys).toEqual({ ACME_MODELS: KEY.length + 11 })
  expect(it.engines.view("shop")!.pid).toBe(pid)
})

test("Codex has its folder before the engine looks for it, so that a new person reads who has to sign in and not that something is unsafe", async () => {
  const codex = join(tempDir(), "codex"), it = setUp({ given: { DAYCHAIN_CODEX_HOME: codex } })
  it.engines.want([of("shop")])
  await until(() => it.engines.view("shop")?.is === "up")
  expect([existsSync(codex), statSync(codex).mode & 0o777]).toEqual([true, 0o700])
})

test("a key that is missing is said once, by name, and is over when it is there", async () => {
  const it = setUp({ given: { ACME_MODELS: "" } })
  it.engines.want([of("shop")])
  await until(() => it.engines.view("shop")?.is === "up")
  expect(it.troubles.list("shop")).toMatchObject([{ id: "key:shop", kind: "model-key", fixes: "person" }])
  expect(it.troubles.list()[0]!.what).toBe("Garden shop lacks ACME_MODELS.")
  it.given["ACME_MODELS"] = KEY
  await it.engines.keysChanged()
  expect(it.troubles.list()).toEqual([])
})

test("what the vault refuses does not come from anywhere else, and what it does not have does", async () => {
  const refuses = (why: string) => () => ({ door: { hand: async () => { throw Object.assign(new Error("no"), { why, secret: "ACME_MODELS", says: "This key may not go there." }) } } }) as any
  const no = setUp({ vault: refuses("wrong_host") }), unagreed = setUp({ vault: refuses("no_rule") }), none = setUp({ vault: refuses("missing") }), asked: unknown[] = []
  const has = setUp({ vault: () => ({ door: { hand: async (asking: unknown) => { asked.push(asking); return `${KEY}-of-the-vault` } } }) as any })
  for (const it of [no, unagreed, none, has]) it.engines.want([of("shop")])
  await until(() => [no, unagreed, none, has].every(it => it.said("shop").some(line => line.keys)))
  expect([no, unagreed, none, has].map(it => it.said("shop").find(line => line.keys).keys)).toEqual([{}, {}, { ACME_MODELS: KEY.length }, { ACME_MODELS: KEY.length + 13 }])
  expect(no.troubles.list()[0]!.fix).toBe("This key may not go there.")
  expect(asked).toEqual([{ factory: "f1", project: "a/shop", secret: "ACME_MODELS", by: { kind: "provider", name: "acme" }, role: null, task: null, attempt: null, person: null }])
})

test("an engine that breaks is started again, and never while the one before still runs", async () => {
  const it = setUp()
  it.engines.want([of("shop")])
  await until(() => it.engines.view("shop")?.is === "up")
  const first = it.engines.view("shop")!.pid!
  process.kill(first, "SIGKILL")
  await until(() => it.troubles.list("shop").some(({ kind }) => kind === "engine-stopped"))
  await until(() => it.engines.view("shop")?.is === "up")
  expect(it.engines.view("shop")!.pid).not.toBe(first)
  expect(it.troubles.list("shop")).toEqual([])

  // Taken away and wanted again at once, while it still puts its work away.
  it.does("shop", "slow")
  const second = it.engines.view("shop")!.pid!
  it.engines.want([])
  it.engines.want([of("shop")])
  await until(() => it.engines.view("shop")?.is === "up")
  const lines = it.said("shop"), ended = lines.findIndex(line => line.pid === second && line.end === 0), started = lines.findLastIndex(line => line.start)
  expect(ended).toBeGreaterThan(0)
  expect(started).toBeGreaterThan(ended)
  expect(alive(second)).toBe(false)
})

test("what only a person can put right is said in the engine's words, and left alone until it changes", async () => {
  const it = setUp()
  it.does("shop", "wrong")
  it.engines.want([of("shop")])
  await until(() => it.engines.view("shop")?.is === "stuck")
  expect(it.troubles.list()).toMatchObject([{ id: "engine:shop", kind: "engine-stopped", fixes: "person" }])
  expect(it.troubles.list()[0]!.what).toBe("The engine of Garden shop cannot work. The factory files name a model that is not here.")
  await Bun.sleep(200)
  expect(it.said("shop").filter(line => line.start)).toHaveLength(1)
  // Other files that were approved: worth another try.
  it.does("shop", "")
  it.engines.want([of("shop", "2")])
  await until(() => it.engines.view("shop")?.is === "up")
  expect(it.troubles.list()).toEqual([])
})

test("what the engine itself says is wrong is in the list, and what is meant is not", async () => {
  const it = setUp()
  it.does("shop", "signed-out")
  it.engines.want([of("shop")])
  await until(() => it.troubles.list().length)
  expect(it.troubles.list()).toMatchObject([{ id: "credentials:shop", kind: "model-sign-in", what: "Garden shop: Nobody is signed in to Codex.", fixes: "person" }])
  it.does("shop", "")
  mkdirSync(join(it.home, "holds"), { recursive: true })
  writeFileSync(join(it.home, "holds", "update"), "")
  await until(() => it.engines.view("shop")?.snapshot?.holds.some(({ reason }) => reason === "update"))
  expect(it.troubles.list()).toEqual([])
})

test("a model program that is not there is to be installed, not signed in to", async () => {
  const it = setUp()
  it.does("shop", "not-installed")
  it.engines.want([of("shop")])
  await until(() => it.troubles.list().length)
  expect(it.troubles.list()).toMatchObject([{ id: "credentials:shop", kind: "model-sign-in", what: "Garden shop: codex is not installed. pi is not installed.", fix: "Install the model program on the computer of the factory.", fixes: "person" }])
})

test("a model that keeps failing is in the list until it answers again, and an engine that cannot tell is asked in vain", async () => {
  const it = setUp(), codex = join(it.home, "codex-says"), signedIn = (yes: boolean) => writeFileSync(codex, `#!/bin/sh\necho "${yes ? "Logged in" : "Not logged in"}"\n`, { mode: 0o755 })
  signedIn(true)
  it.given["DAYCHAIN_CODEX"] = codex
  it.does("shop", "away")
  it.does("blog", "older")
  it.engines.want([of("shop"), of("blog")])
  await until(() => it.troubles.list().length)
  expect(it.troubles.list()).toMatchObject([{ id: "model:shop", kind: "other", project: "shop", fixes: "factory", what: "Garden shop: codex/gpt-6 is left alone for a while, because it failed 3 times in a row. 503 Service Unavailable: the provider does not answer." }])
  it.does("shop", "")
  await until(() => !it.troubles.list().length)
  // Without a sign-in no waiting helps, so a person hears what to do.
  signedIn(false)
  await it.programs.account("codex", true)
  it.does("shop", "away")
  await until(() => it.troubles.list().length)
  expect(it.troubles.list()).toMatchObject([{ id: "model:shop", kind: "model-sign-in", what: "Garden shop: Nobody is signed in to Codex.", fix: "Sign the factory in: daychain accounts:sign-in codex", fixes: "person" }])
  // Nobody asks a model for a project that is gone.
  it.engines.want([of("blog")])
  await until(() => !it.troubles.list().length)
  await Bun.sleep(100)
  expect(it.troubles.list()).toEqual([])
})

test("an engine that does not say which models it leaves alone is read by its tries", () => {
  const one = (outcome: Try["outcome"], more: Partial<Try> = {}): Try => ({ model: "gpt-6", harness: "codex", outcome, reason: "", detail: outcome === "infra" ? "gpt-6: codex ended without an answer." : "", ended: 1_000, ...more }), bad = one("infra")
  expect(failing([bad, bad, one("accepted")], 2_000)).toMatchObject([{ name: "codex/gpt-6", failures: 2, says: "codex ended without an answer." }])
  expect(failing([one("infra", { harness: "codex, acme" }), one("infra", { harness: "codex, acme" })], 2_000)).toMatchObject([{ name: "codex@acme/gpt-6" }])
  // One failure is bad luck, and a try that runs says nothing yet.
  expect(failing([bad, one("accepted")], 2_000)).toEqual([])
  expect(failing([one("running", { ended: null }), bad, bad], 2_000)).toHaveLength(1)
  expect(failing([one("infra", { detail: "The engine restarted during this step." }), bad, bad], 2_000)).toHaveLength(1)
  // It was not the model that failed, or it answered again, or nobody has asked it for a long time.
  expect(failing([one("infra", { detail: "Docker does not answer." }), one("infra", { detail: "Docker does not answer." })], 2_000)).toEqual([])
  expect(failing([one("rejected"), bad, bad], 2_000)).toEqual([])
  expect(failing([bad, bad], 2_000 + 3_600_000)).toEqual([])
  expect(failing([bad, one("accepted", { model: "other" }), bad], 2_000)).toHaveLength(1)
})

test("everything can be brought to rest, and goes on after that", async () => {
  const it = setUp()
  it.does("shop", "work")
  it.engines.want([of("shop"), of("blog")])
  await until(() => ["shop", "blog"].every(id => it.engines.view(id)?.is === "up"))
  let quiet = false
  const rest = it.engines.quiet().then(() => { quiet = true })
  // The engine has seen that nothing new may start, and still has a step that runs.
  await until(() => it.said("shop").some(line => line.held?.includes("service-restart")))
  await Bun.sleep(60)
  expect(quiet).toBe(false)
  it.does("shop", "")
  await rest
  expect(existsSync(join(it.home, "holds", "service-restart"))).toBe(true)
  it.engines.release()
  expect(existsSync(join(it.home, "holds", "service-restart"))).toBe(false)
  const before = it.engines.view("shop")!.pid
  await it.engines.allAgain()
  await until(() => it.engines.view("shop")?.is === "up" && it.engines.view("shop")!.pid !== before)
  expect(existsSync(join(it.home, "holds", "service-restart"))).toBe(false)
})

test("what has to be there first is waited for, and can be given up", async () => {
  let ready = false
  const it = setUp({ prepare: async ({ id }) => { if (id === "shop" && !ready) throw new NotYet("Somebody has to fetch the image.") } })
  it.engines.want([of("shop"), of("blog")])
  await until(() => it.engines.view("shop")?.is === "stuck" && it.engines.view("blog")?.is === "up")
  expect(it.said("shop")).toEqual([])
  ready = true
  await it.engines.again("shop")
  await until(() => it.engines.view("shop")?.is === "up")

  let given: AbortSignal | null = null
  const slow = setUp({ prepare: (_, signal) => { given = signal; return new Promise((_, fail) => signal.addEventListener("abort", () => fail(new Error("Stopped.")))) } })
  slow.engines.want([of("shop")])
  await until(() => given)
  slow.engines.want([])
  await slow.engines.ended("shop")
  expect([given!.aborted, slow.said("shop")]).toEqual([true, []])
})

test("the process of an engine ends by itself when its service is gone, also a killed one", async () => {
  const it = setUp(), script = join(it.home, "service.ts")
  writeFileSync(script, `
    import { openEngines } from ${JSON.stringify(join(import.meta.dir, "../src/engines/index.ts"))}
    const nothing = { add() {}, hide() {}, put() {}, clear() {}, list: () => [], follow: () => () => {} }
    const engines = openEngines({ home: ${JSON.stringify(it.home)}, settings: { now: () => ({ zone: "Asia/Tokyo", computersMb: 1024 }), said: () => false, follow: () => () => {} }, log: nothing, troubles: nothing, keys: { of: async () => ({ values: {}, missing: [] }) }, programs: { childEnv: () => ({ PATH: process.env.PATH }) }, command: ${JSON.stringify([process.execPath, SCRIPT])}, pace: ${JSON.stringify(pace)} } as any)
    engines.want([${JSON.stringify({ ...of("shop") })}])
    setInterval(() => {}, 1000)
  `)
  const service = Bun.spawn([process.execPath, script], { stdout: "ignore", stderr: "inherit" })
  try {
    await until(() => existsSync(engineDoor(it.home, "f1", "a/shop")))
    const { pid } = it.said("shop")[0]
    expect(alive(pid)).toBe(true)
    service.kill("SIGKILL")
    await until(() => !alive(pid))
    expect(it.said("shop").at(-1)).toEqual({ pid, end: 0 })
  } finally { service.kill("SIGKILL"); rmSync(script, { force: true }) }
})

test("an engine that was taken away while its things were made ready is not started any more", async () => {
  const ready = Promise.withResolvers<void>(), it = setUp({ prepare: () => ready.promise })
  it.engines.want([of("shop")])
  await until(() => it.engines.view("shop")?.is === "starting")
  it.engines.want([])
  ready.resolve()
  await it.engines.ended("shop")
  expect(it.said("shop")).toEqual([])
  expect(it.log.read({ limit: 50, find: "Started as process" }).items).toEqual([])
})
