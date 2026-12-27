// A computer in a folder: the whole program in several versions, really made and signed with a key of this test, an address where newer versions lie, and
// the service of a throw-away state folder. Every process that is ended here is one that this file started, by its own number.

import { generateKeyPairSync } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import type { Answer, Options } from "../../../api/contract"
import type { Input, Name, Output } from "../../../api/operations"
import { makeClient } from "../../../api/src/client"
import { type Newest, writeNewest } from "../../../linux/src/program/newest"
import { publicHalf, seal, thisSystem } from "../../../linux/src/program/release"
import { compile } from "../../../tools/compile"

type Job = Output<"jobs.get">
const WORD = "seven yellow boats sail"
const REPOSITORY = join(import.meta.dir, "../../..")
const { privateKey } = generateKeyPairSync("ed25519")
/** The one that the running tests start with, one that is newer, and one that is newer and does not start. */
export const OLD = "0.1.0", NEW = "0.2.0", BROKEN = "0.3.0"

/** The same as src/update/pace.ts, quicker, and with a place where the process ends itself as a power cut would end it. */
const PACE = `
import { appendFileSync, existsSync, rmSync } from "node:fs"
export const limits = { drainMs: 20_000, answerMs: 15_000, steadyMs: 700, watchMs: 1_500 }
export const STOP_MS = 20_000, AGAIN_MS = 200, DRAIN_MS = 20_000, FIRST_MS = Number(process.env.FIRST_MS ?? 3_600_000), ROUND_MS = 300
export const step = name => {
  if (process.env.STEPS) appendFileSync(process.env.STEPS, name + "\\n")
  const kill = process.env.KILL
  if (kill && existsSync(kill + "/" + encodeURIComponent(name))) { rmSync(kill + "/" + encodeURIComponent(name)); process.kill(process.pid, "SIGKILL") }
}
`
function as(version: string): Bun.BunPlugin {
  return {
    name: `Daychain ${version} of a test`,
    setup(build) {
      const put = (filter: RegExp, contents: string | ((text: string) => string), loader: Bun.Loader): void => void build.onLoad({ filter }, ({ path }) => ({ contents: typeof contents === "string" ? contents : contents(readFileSync(path, "utf8")), loader }))
      put(/\/server\/src\/update\/pace\.ts$/, PACE, "ts")
      put(/\/linux\/src\/program\/release-key\.ts$/, `export const RELEASE_KEY = ${JSON.stringify(publicHalf(privateKey))}`, "ts")
      // The engine is the played one of the other tests: what it does is told to it with a file.
      put(/\/server\/src\/engines\/child\.ts$/, `export async function engineProcess() { await import(${JSON.stringify(join(REPOSITORY, "server/test/stand-in/engine.ts"))}); return await new Promise(() => {}) }`, "ts")
      put(/\/server\/package\.json$/, text => JSON.stringify({ ...JSON.parse(text), version }), "json")
      put(/\/factory\/src\/box\.ts$/, text => text.replace(/export const version = "[^"]+"/, `export const version = "${version}"`), "ts")
    },
  }
}

let made: Promise<string> | null = null
/** Every file with tests takes them away again when it has ended. They are large, and the end of the process comes without a word under bun test. */
export async function programsGone(): Promise<void> { const folder = await made?.catch(() => null); made = null; if (folder) rmSync(folder, { recursive: true, force: true }) }
/** The folder with the programs. They are made once for all tests of a file. */
export const programs = (): Promise<string> => (made ??= (async () => {
  const folder = mkdtempSync(join(tmpdir(), "dx-programs-"))
  for (const version of [OLD, NEW]) {
    const wrong = await compile(join(REPOSITORY, "cli/src/main.ts"), join(folder, version), undefined, undefined, [as(version)])
    if (wrong) throw new Error(wrong)
  }
  seal(join(folder, NEW), { version: NEW, system: thisSystem }, privateKey)
  writeFileSync(join(folder, BROKEN), `#!/bin/sh\ncase "$1" in\nserve) echo "It does not start." >&2; exit 1;;\n--version) echo '{"data":{"version":"${BROKEN}"}}'; exit 0;;\nesac\n"${join(folder, NEW)}" "$@"\nexit $?\n`)
  chmodSync(join(folder, BROKEN), 0o755)
  seal(join(folder, BROKEN), { version: BROKEN, system: thisSystem }, privateKey)
  return folder
})())

export class Computer {
  readonly root = realpathSync(mkdtempSync(join(tmpdir(), "dx-")))
  readonly home: string
  readonly keep: string
  readonly log: string
  readonly steps: string
  readonly kill: string
  #server: ReturnType<typeof Bun.serve> | null = null
  #service: Bun.Subprocess | null = null
  env: Record<string, string> = {}

  constructor(readonly made: string, home?: string) {
    this.home = home ?? join(this.root, "state")
    this.keep = `${this.home}.keep`
    this.log = join(this.root, "log")
    this.steps = join(this.root, "steps")
    this.kill = join(this.root, "kill")
    for (const folder of [this.home, this.kill, join(this.root, "dist"), join(this.root, "home")]) mkdirSync(folder, { recursive: true })
    this.settings({ port: null })
  }
  settings(more: object): void {
    const file = join(this.home, "config.json"), before = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as object : {}
    writeFileSync(file, JSON.stringify({ ...before, ...more }), { mode: 0o600 })
  }

  // ── The address with newer versions ──

  publish(version: string, change: (newest: Newest) => Newest = it => it, key = privateKey): string {
    const dist = join(this.root, "dist"), file = `daychain-${version}`, program = readFileSync(join(this.made, version))
    writeFileSync(join(dist, file), program)
    writeFileSync(join(dist, `daychain-${thisSystem}.json`), writeNewest(change({ v: 1, version, system: thisSystem, file, bytes: program.length, sha256: new Bun.CryptoHasher("sha256").update(program).digest("hex"), notes: "Faster lists.", made: Date.now() }), key))
    this.#server ??= Bun.serve({ hostname: "127.0.0.1", port: Number(process.env["DAYCHAIN_TEST_PORT"] ?? 0), fetch: request => { const file = Bun.file(join(dist, basename(new URL(request.url).pathname))); return file.size ? new Response(file) : new Response("no", { status: 404 }) } })
    const address = `http://127.0.0.1:${this.#server.port}`
    this.settings({ updatesFrom: address })
    return address
  }

  // ── The service ──

  get pid(): number | null { return this.#service && this.#service.exitCode === null && this.#service.signalCode === null ? this.#service.pid : null }
  start(version = OLD): void {
    this.#service = Bun.spawn(["/bin/sh", "-c", `exec "$0" serve >>"$1" 2>&1`, join(this.made, version), this.log], { cwd: "/", env: this.#env(), stdin: "ignore", stdout: "ignore", stderr: "ignore" })
  }
  #env(): Record<string, string> { return { HOME: join(this.root, "home"), PATH: "/usr/bin:/bin:/usr/sbin:/sbin", TMPDIR: this.root, DAYCHAIN_HOME: this.home, STEPS: this.steps, KILL: this.kill, ...this.env } }
  /** Null: it did not end in time. */
  async ended(ms = 40_000): Promise<number | string | null> { const service = this.#service!; return await Promise.race([service.exited.then(() => service.signalCode ?? service.exitCode), Bun.sleep(ms).then(() => null)]) }
  async stop(): Promise<void> { if (this.pid) { this.#service!.kill("SIGTERM"); if (await this.ended() === null) { this.#service!.kill("SIGKILL"); throw new Error(`The service did not stop.\n${this.said()}`) } } }
  said(): string { return existsSync(this.log) ? readFileSync(this.log, "utf8") : "" }
  /** Which version answers, told to whoever is signed in. Null: none does. */
  async version(): Promise<string | null> {
    try {
      const { ok } = await (await fetch("http://localhost/api/health", { unix: join(this.home, "door.sock"), signal: AbortSignal.timeout(2_000) } as RequestInit)).json() as { ok: boolean }
      const about = ok ? await this.call("factory.about", {}) : null
      return about?.got === "data" ? about.data.version : null
    } catch { return null }
  }
  async up(version?: string, ms = 60_000): Promise<string> {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) { const now = await this.version(); if (now && (!version || now === version)) return now }
    throw new Error(`The service does not answer${version ? ` as ${version}` : ""}.\n${this.said()}`)
  }

  // ── Whoever sits in front of it ──

  async command(...words: string[]): Promise<{ code: number; out: string; err: string; data: any }> {
    const child = Bun.spawn([join(this.made, OLD), ...words, "--json"], { cwd: "/", env: this.#env(), stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    let data: any = null
    try { data = JSON.parse(out) } catch { /* It said nothing for programs. */ }
    return { code, out, err, data }
  }
  /** As the owner in the app: the sign-in of this computer, over the private door. */
  async call<N extends Name>(name: N, input: Input<N>, options: Options = {}): Promise<Answer<Output<N>>> {
    const token = readFileSync(join(this.home, "desktop.token"), "utf8").trim(), door = join(this.home, "door.sock")
    const client = makeClient({ where: "the computer", fetch: (path, init) => fetch(`http://localhost${path}`, { ...init, unix: door } as RequestInit), close() {} }, { kind: "person", token })
    return await client.ask(name, input, options) as Answer<Output<N>>
  }
  /** The same, with the yes of the owner after it where one is asked for. */
  async #settled(name: Name, input: object): Promise<Answer> {
    const answer = await this.call(name, input as never) as Answer
    if (answer.got !== "ask") return answer
    await this.call("proofs.add", { kind: "word", name: "My word", answer: WORD })
    const settled = await this.call("asks.settle", { ask: answer.ask.code, seen: answer.ask.seen, yes: true, proof: { kind: "word", answer: WORD } })
    if (settled.got !== "data") throw new Error(`${JSON.stringify(settled)}\n${this.said()}`)
    return settled.data.result as Answer
  }
  /** Gives the job that it became. */
  async yes(name: Name, input: object): Promise<Job> { const answer = await this.#settled(name, input) as { job?: Job }; if (!answer.job) throw new Error(JSON.stringify(answer)); return answer.job }
  /** Gives what came of it at once. */
  async done(name: Name, input: object): Promise<any> { const answer = await this.#settled(name, input) as { data?: unknown }; return answer.data ?? answer }
  /** The job once it is over, also when the service goes away meanwhile. */
  async end(id: string, ms = 60_000): Promise<Job> {
    let last = "nothing"
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) try {
      const answer = await this.call("jobs.get", { job: id })
      if (answer.got === "data" && answer.data.ended !== null) return answer.data
      last = answer.got === "data" ? answer.data.says : JSON.stringify(answer)
    } catch { /* It is away for a moment. */ }
    throw new Error(`The job did not end. The last that it said: ${last}\n${this.said()}`)
  }

  async over(): Promise<void> {
    if (this.pid) await this.stop().catch(() => {})
    await this.#server?.stop(true)
    rmSync(this.root, { recursive: true, force: true })
  }
  /** Names and sizes of everything in a folder, for comparing. */
  static all(folder: string): string[] { return readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => { const path = join(entry.parentPath, entry.name); return `${path.slice(folder.length)} ${statSync(path).size}` }).sort() }
}
