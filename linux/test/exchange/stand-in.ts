// A program for one version of a factory, for the tests only: a service that works all the time, in real databases, and
// notices when it is given data that does not belong to it. Called as `stand-in.ts <version> <words>`.

import { Database } from "bun:sqlite"
import { createHash } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { work } from "../../src/backup/work"
import type { AdminState, HoldForWork } from "../../src/contract"
import { tryOut } from "../../src/restore/try"
import { openStore } from "../../../server/src/store"

const [version = "", word, ...args] = process.argv.slice(2), number = Number(version.split(".")[0])
if (word === "--version") {
  console.log(JSON.stringify({ ok: true, data: { version } }))
  process.exit(0)
}
// Its engine is played, so its record is opened as what it is. The real ones are opened in server/test/keeping.
if (word === "server:data" && args[0] === "try") {
  console.log(JSON.stringify(await tryOut(Bun.stdin.stream(), join(args[1]!, "try.partial"), { "engine.db": file => new Database(file, { readwrite: true, create: false }) })))
  process.exit(0)
}
if (word === "server:data") process.exit(await work(args))

export type Behaviour = { /** Ends at its start, after it changed half of the data. */ breaks?: true; /** Stays up and never answers. */ silent?: true; /** Works on although it was asked to hold. */ deaf?: true; /** Falls after this long. */ falls?: number; /** Falls when it has finished this many steps. */ fallsAtWork?: number; /** Answers only after this long. */ late?: number; /** How long one step takes. */ stepMs?: number }
// systemd gives the first two. The log lies outside the data, so that no update and no restore changes it.
const home = process.env["DAYCHAIN_HOME"]!, run = process.env["DAYCHAIN_RUN"] ?? process.env["RUNTIME_DIRECTORY"]!, log = process.env["DAYCHAIN_LOG"] ?? join(home, "../steps.log")
const note = (line: string) => appendFileSync(log, `${line}\n`)
const behaviour: Behaviour = JSON.parse(process.env["DAYCHAIN_BEHAVIOUR"] ?? "{}")[version] ?? {}

const state = join(home, "engines/acme"), repository = join(home, "projects/shop")
mkdirSync(join(state, "evidence"), { recursive: true })
const git = (...words: string[]) => {
  const { exitCode, stdout, stderr } = Bun.spawnSync(["git", "-C", repository, ...words], { env: { PATH: process.env["PATH"], HOME: "/nonexistent", GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.com", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.com" } })
  if (exitCode) throw new Error(stderr.toString())
  return stdout.toString().trim()
}
if (!existsSync(repository)) {
  mkdirSync(repository, { recursive: true })
  git("init", "-q", "-b", "main")
  writeFileSync(join(repository, "shop.txt"), "a shop\n")
  git("add", ".")
  git("commit", "-q", "-m", "first")
}
if (!existsSync(join(home, "key"))) writeFileSync(join(home, "key"), crypto.randomUUID())
openStore(join(home, "control.db")).close()

const open = (file: string, tables: string): Database => {
  const db = new Database(file)
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; ${tables}`)
  const { user_version: found } = db.query("PRAGMA user_version").get() as { user_version: number }
  if (found > number) { note(`MIX program ${number} data ${found} ${file}`); process.exit(1) }
  if (found < number) {
    if (found) db.exec(`ALTER TABLE step ADD COLUMN since${number} INTEGER`)
    db.exec(`PRAGMA user_version = ${number}`)
  }
  return db
}
// Two databases, one after the other: whoever is stopped in between leaves a new one beside an old one.
const engine = open(join(state, "engine.db"), "CREATE TABLE IF NOT EXISTS step(n INTEGER PRIMARY KEY); CREATE TABLE IF NOT EXISTS evidence(run TEXT, file TEXT, sha256 TEXT); CREATE TABLE IF NOT EXISTS task(n INTEGER PRIMARY KEY, commit_id TEXT)")
if (behaviour.breaks) process.exit(1)
const second = open(join(home, "second.db"), "CREATE TABLE IF NOT EXISTS step(n INTEGER PRIMARY KEY)")
note(`start ${number}`)

const holds = () => (existsSync(join(home, "holds")) ? readdirSync(join(home, "holds")) as HoldForWork[] : [])
const own = crypto.randomUUID()
let working = 0, leaving = false
// A test that was stopped takes its services with it, also one that it had only just started.
const parent = process.ppid
if (process.env["DAYCHAIN_RUN"]) setInterval(() => { if (process.ppid !== parent || parent === 1) process.exit(1) }, 500)
rmSync(join(run, "admin.sock"), { force: true })
if (!behaviour.silent) setTimeout(() => Bun.serve({
  unix: join(run, "admin.sock"),
  fetch: request => Response.json(request.url.endsWith("/first-owner") ? { id: "p1", name: "Anna" } : request.url.endsWith("/invites") ? { code: "AAAA-BBBB-CCCC", ends: Date.now() + 900_000, person: "Anna" } : { key: readFileSync(join(home, "key"), "utf8"), name: "Acme", version, run: own, ready: true, working, waiting: 0, holds: behaviour.deaf ? [] : holds(), trouble: null, owners: [{ id: "p1", name: "Anna" }] } satisfies AdminState),
}), behaviour.late ?? 0)
process.on("SIGTERM", () => { leaving = true })
if (behaviour.falls) setTimeout(() => process.exit(1), behaviour.falls)

let finished = 0
for (let { n } = engine.query("SELECT coalesce(max(n), 0) AS n FROM step").get() as { n: number }; !leaving;) {
  if (holds().length && !behaviour.deaf) { await Bun.sleep(5); continue }
  working = 1
  await Bun.sleep(behaviour.stepMs ?? 2)
  n++
  // Proof is on the disk before the record speaks of it, and a merge before its task is done.
  if (n % 5 === 0) {
    const text = `proof ${n}`
    mkdirSync(join(state, "evidence", `run-${n}`), { recursive: true })
    writeFileSync(join(state, "evidence", `run-${n}`, "seen.txt"), text)
    engine.query("INSERT INTO evidence VALUES(?, 'seen.txt', ?)").run(`run-${n}`, createHash("sha256").update(text).digest("hex"))
  }
  if (n % 40 === 0) engine.query("INSERT INTO task VALUES(?, ?)").run(n, (git("commit", "-q", "--allow-empty", "-m", `task ${n}`), git("rev-parse", "HEAD")))
  engine.query("INSERT INTO step(n) VALUES(?)").run(n)
  second.query("INSERT INTO step(n) VALUES(?)").run(n)
  note(`done ${n} by ${number}`)
  working = 0
  if (++finished === behaviour.fallsAtWork) process.exit(1)
  await Bun.sleep(1)
}
engine.close()
second.close()
process.exit(0)
