// A server in a folder: systemd is this test, the service is stand-in.ts, and every command is a process of its own that can be killed.

import { Database } from "bun:sqlite"
import { generateKeyPairSync } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type AdminState, places, type Places } from "../../src/contract"
import { publicHalf, seal, thisSystem } from "../../src/program/release"
import type { Behaviour } from "./stand-in"
import type { Order, Told } from "./operate"

const KEYS = generateKeyPairSync("ed25519")
export const signer = KEYS.privateKey, KEY = publicHalf(KEYS.privateKey)
const HERE = import.meta.dir

export class World {
  readonly root = mkdtempSync(join(tmpdir(), "dx-"))
  readonly where: Places = places("acme", this.root)
  readonly log = join(this.root, "log")
  behaviour: Record<string, Behaviour> = {}
  /** Whether systemd starts the command that waits for the end of another one. Without it a test sees what a killed command left. */
  guards = false
  #child: Bun.Subprocess | null = null
  #is: "active" | "activating" | "inactive" | "failed" = "inactive"
  #restarts = 0
  #turn = 0
  #over = false
  #commands = new Set<Bun.Subprocess>()
  #manager

  constructor(version = "1.0.0") {
    const { where, root } = this
    for (const folder of [where.settings, join(where.data, "data-1"), join(where.data, "home"), where.admin, where.backups, where.run, join(where.program, "versions", version), join(root, "opt/daychain/bin")]) mkdirSync(folder, { recursive: true })
    writeFileSync(this.log, "")
    writeFileSync(where.card, JSON.stringify({ v: 1, short: "acme", name: "Acme", updating: false }))
    symlinkSync("data-1", join(where.data, "live"))
    writeFileSync(join(where.data, "data-1/config.json"), JSON.stringify({ name: "Acme" }))
    this.release(version, join(where.program, "versions", version, "daychain"))
    this.release(version, where.command)
    symlinkSync(`versions/${version}`, join(where.program, "current"))
    this.#manager = Bun.serve({ unix: join(root, "systemd"), idleTimeout: 0, fetch: async request => Response.json(await this.#systemctl(await request.json() as string[])) })
  }

  /** A program of that version, signed by the made-up key. */
  release(version: string, file = join(this.root, `daychain-${version}`), system = thisSystem): string {
    writeFileSync(file, `#!/bin/sh\nexec "${process.execPath}" "${join(HERE, "stand-in.ts")}" ${version} "$@"\n`)
    chmodSync(file, 0o755)
    seal(file, { version, system }, signer)
    return file
  }

  // ── The part of systemd ──

  async #systemctl([word, , ...more]: string[]): Promise<{ code: number; out: string; err: string }> {
    if (more[0] === "daychain-settle@acme.service") { if (this.guards) this.begin({ do: "guard" }); return { code: 0, out: "", err: "" } }
    if (word === "start") return this.start()
    if (word === "stop") await this.stop()
    if (word === "show") return { code: 0, err: "", out: more[1]!.split(",").map(name => `${name}=${{ ActiveState: this.#is, SubState: "", ExecMainStatus: "1", NRestarts: String(this.#restarts) }[name]}`).join("\n") }
    return { code: 0, out: "", err: "" }
  }
  async start() {
    if (this.#child || this.#over) return { code: 0, out: "", err: "" }
    const turn = ++this.#turn, program = join(this.where.program, "current/daychain")
    this.#is = "active"
    if (!existsSync(program)) {
      this.#later(turn)
      return { code: 1, out: "", err: "Job for the service failed: there is no such program." }
    }
    const child = this.#child = Bun.spawn([program, "serve"], { env: { PATH: process.env["PATH"], DAYCHAIN_HOME: join(this.where.data, "live"), DAYCHAIN_RUN: this.where.run, DAYCHAIN_LOG: this.log, DAYCHAIN_BEHAVIOUR: JSON.stringify(this.behaviour) }, stdout: "ignore", stderr: Bun.file(join(this.root, "errors")) })
    void child.exited.then(() => { if (this.#child === child) { this.#child = null; this.#later(turn) } })
    return { code: 0, out: "", err: "" }
  }
  #later(turn: number) {
    if (turn !== this.#turn) return
    this.#is = "activating"
    setTimeout(() => { if (turn === this.#turn) { this.#restarts++; void this.start() } }, 100)
  }
  async stop() {
    this.#turn++
    const child = this.#child
    child?.kill("SIGTERM")
    await child?.exited
    this.#child = null
    this.#is = "inactive"
  }
  /** The power goes, and the server starts again: first the service, and then what was interrupted. */
  async reboot() {
    this.#turn++
    const child = this.#child
    this.#child = null
    child?.kill("SIGKILL")
    await child?.exited
    await this.start()
  }
  async over() {
    this.#over = true
    for (const command of this.#commands) command.kill("SIGKILL")
    await this.stop()
    await this.#manager.stop(true)
    rmSync(this.root, { recursive: true, force: true })
  }

  // ── Commands ──

  begin(order: Order) {
    const command = Bun.spawn([process.execPath, join(HERE, "operate.ts"), this.root, KEY, JSON.stringify(order)], { env: { PATH: process.env["PATH"], TMPDIR: tmpdir() }, stdout: "pipe", stderr: "pipe", detached: true })
    this.#commands.add(command)
    void command.exited.then(() => this.#commands.delete(command))
    return command
  }
  async command(order: Order): Promise<Told & { killed: boolean }> {
    const child = this.begin(order), [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    const steps = existsSync(join(this.root, "steps")) ? readFileSync(join(this.root, "steps"), "utf8").split("\n").filter(Boolean) : []
    rmSync(join(this.root, "steps"), { force: true })
    if (child.signalCode) return { killed: true, code: -1, data: {}, said: "", steps }
    if (!out) throw new Error(err)
    return { killed: false, ...JSON.parse(out) as Told, steps }
  }

  // ── What a person or the next command finds ──

  async state(): Promise<AdminState | null> {
    try { return await (await fetch("http://localhost/admin/state", { unix: join(this.where.run, "admin.sock"), signal: AbortSignal.timeout(500) } as RequestInit)).json() as AdminState } catch { return null }
  }
  async until(what: (state: AdminState | null) => boolean, ms = 5_000): Promise<AdminState | null> {
    for (const end = Date.now() + ms; ;) {
      const state = await this.state()
      if (what(state)) return state
      if (Date.now() > end) throw new Error(`It did not get there. ${JSON.stringify(state)} ${this.lines().slice(-5).join(" | ")} ${readFileSync(join(this.root, "errors"), "utf8").slice(-500)}`)
      await Bun.sleep(10)
    }
  }
  lines = (): string[] => readFileSync(this.log, "utf8").split("\n").filter(Boolean)
  /** Every step that the service said it finished. */
  done = (): number[] => this.lines().flatMap(line => (line.startsWith("done ") ? [Number(line.split(" ")[1])] : []))
  async works(steps = 5) { const before = this.done().length; for (const end = Date.now() + 5_000; this.done().length < before + steps; await Bun.sleep(5)) if (Date.now() > end) throw new Error("It does not work on.") }

  live = (): string => realpathSync(join(this.where.data, "live"))
  data(file: "engines/acme/engine.db" | "second.db", root = this.live()): { version: number; steps: Set<number> } {
    const db = new Database(join(root, file), { readwrite: true, create: false })
    try { return { version: (db.query("PRAGMA user_version").get() as { user_version: number }).user_version, steps: new Set((db.query("SELECT n FROM step").all() as { n: number }[]).map(row => row.n)) } } finally { db.close() }
  }
  /** What is there: the program and both databases have to be of one version. */
  versions() {
    return { program: Number(readlinkSync(join(this.where.program, "current")).replace("versions/", "").split(".")[0]), engine: this.data("engines/acme/engine.db").version, second: this.data("second.db").version }
  }
  /** The way back from an update, and whether what belongs to it is there. */
  wayBack(): { id: string; from: string; copy: boolean; program: boolean } | null {
    const file = join(this.where.admin, "way-back.json")
    if (!existsSync(file)) return null
    const { id, from } = JSON.parse(readFileSync(file, "utf8")) as { id: string; from: string }
    return { id, from, copy: existsSync(join(this.where.data, `before-${id}`, "databases.json")), program: existsSync(join(this.where.program, "versions", from, "daychain")) }
  }
  left() {
    const { where } = this, back = this.wayBack()
    return [...readdirSync(where.data).filter(name => (name.startsWith("before-") && name !== `before-${back?.id}`) || name.endsWith(".partial")), ...readdirSync(where.backups).filter(name => name.endsWith(".partial")), ...readdirSync(where.admin).filter(name => name === "update.json"), ...readdirSync(join(where.program, "versions")).filter(name => name !== back?.from && !readlinkSync(join(where.program, "current")).endsWith(name)), ...(JSON.parse(readFileSync(where.card, "utf8")).updating ? ["card"] : [])]
  }
}
