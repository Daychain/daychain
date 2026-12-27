// Factories on disk, each in a folder of its own. They go with afterAll(clean).

import { appendFileSync, cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import * as factory from "../src/index"
import type { Answers, Change, Found, LockedSource, Recipe, Resolution, Result, Where } from "../src/contract"
import type { Files } from "../src/files"
import { State } from "../src/state"
import type { Texts } from "./help"

const made: string[] = []
export const clean = (): void => { for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true }); empty = null }
export const folder = (texts: Texts = {}): string => { const path = realpathSync(mkdtempSync(join(tmpdir(), "daychain-test-"))); made.push(path); put(path, texts); return path }

export function put(root: string, texts: Texts): void {
  for (const [path, text] of Object.entries(texts)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text) }
}
/** Git with nothing of this machine's own settings. */
export function git(root: string, ...args: string[]): string {
  const run = Bun.spawnSync(["git", "-c", "user.name=Test", "-c", "user.email=test@example.org", "-c", "init.defaultBranch=main", ...args], { cwd: root, env: { PATH: process.env["PATH"], HOME: root, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } })
  if (!run.success) throw new Error(run.stderr.toString())
  return run.stdout.toString().trim()
}
let empty: string | null = null
/** A repository without a commit. Quicker than asking git each time. */
export function project(texts: Texts, address: string | null = null): string {
  const root = folder()
  if (!empty) { empty = folder(); git(empty, "init", "--quiet") }
  cpSync(join(empty, ".git"), join(root, ".git"), { recursive: true })
  if (address) appendFileSync(join(root, ".git/config"), `[remote "origin"]\n\turl = ${address}\n`)
  put(root, texts)
  return root
}
export function repository(texts: Texts, address: string | null = null): string {
  const root = project(texts, address)
  git(root, "add", "-A")
  git(root, "commit", "--quiet", "--allow-empty", "-m", "Begin")
  return root
}

/** As if this machine had fetched these sources itself. */
export const fetched = (where: Where, ...sources: { files: Files; entry: LockedSource }[]): void => { for (const { files, entry } of sources) new State(where).store(files, entry) }
export const here = (root: string): Where => ({ tree: join(root, ".daychain"), home: join(folder(), "state") })
export function good<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.problems.map(item => `${item.file}:${item.line} ${item.what} -> ${item.fix}`).join("\n"))
  return result.value
}
export const FOUND: Found = { factory: false, repository: { owner: "acme", name: "todo", codeForge: "github" }, about: null, made: "Node with npm", from: "package.json", recipe: null, gate: null, notes: [] }
export const NODE: Recipe = { image: "node:26.15.0-bookworm-slim", workdir: "/work", setup: [["npm", "ci"]], services: [], checks: { test: ["npm", "test"] }, env: {}, secrets: [], allowHosts: ["registry.npmjs.org"], limits: { memoryMb: 1024, cpus: 1, pids: 256, minutes: 30, diskMb: 4096 } }
export const ANSWERS: Answers = { name: "Todo", about: "A list of things to do.", preset: "balanced", dayUsd: 20, maker: { harness: "pi", provider: "here", model: "qwen3-coder", effort: "" }, judge: null, providers: { here: { speaks: "openai", url: "http://localhost:11434/v1", local: true } }, starter: null }

export const yes = async (where: Where, resolution: Resolution): Promise<Resolution> => good(await factory.approve(where, { digest: resolution.toApprove!, by: "person:owner", via: "terminal" }))
/** A factory that its owner has said yes to. */
export async function running(where: Where, change: Change): Promise<Resolution> { return yes(where, good(await factory.apply(where, change))) }
