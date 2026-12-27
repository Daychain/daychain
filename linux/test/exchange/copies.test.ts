// What a copy holds, what it says is missing, which copies go, and what somebody who can write on the disk with the copies gets out of it.

import { Database } from "bun:sqlite"
import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { generateKeyPairSync } from "node:crypto"
import { appendFileSync, closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { metAt } from "../../../factory/src/state"
import { engineFolder } from "../../../server/src/engines/folder"
import { openServiceDb } from "../../../server/src/projects/db"
import { needed, withoutSignIn } from "../../src/backup/config"
import { type Copy, copiesIn, notHere, tooMany } from "../../src/backup/copies"
import { finishMove, homeOf, keepOf, moveIn } from "../../src/backup/home"
import { closeList, isOurs, type LeftOut, leftOut } from "../../src/backup/manifest"
import { pack } from "../../src/backup/pack"
import { readParcel } from "../../src/backup/parcel"
import { build } from "../../src/restore/build"
import { places } from "../../src/contract"
import { point, pointsAt } from "../../src/update/files"

setDefaultTimeout(60_000)
const roots: string[] = []
afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }) })
const fresh = (): string => { const root = realpathSync(mkdtempSync(join(tmpdir(), "dx-copies-"))); roots.push(root); return root }
const put = (file: string, text: string): void => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text) }
function git(folder: string, ...words: string[]): string {
  const { exitCode, stdout, stderr } = Bun.spawnSync(["git", "-C", folder, "-c", "user.name=a", "-c", "user.email=a@example.com", ...words], { env: { PATH: process.env["PATH"], HOME: "/nonexistent" } })
  if (exitCode) throw new Error(stderr.toString())
  return stdout.toString().trim()
}
const repository = (folder: string): string => { mkdirSync(folder, { recursive: true }); git(folder, "init", "-q", "-b", "main"); put(join(folder, "a.txt"), "a\n"); git(folder, "add", "."); git(folder, "commit", "-q", "-m", "first"); return folder }

/** Data with projects, as the service keeps them: each with a folder of a person, or in the data itself. */
function data(projects: { id: string; folder?: string }[]): string {
  const live = join(fresh(), "live"), db = (mkdirSync(live), openServiceDb(join(live, "service.db")))
  writeFileSync(join(live, "config.json"), JSON.stringify({ name: "Garden" }))
  writeFileSync(join(live, "factory.key"), generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }))
  for (const { id, folder } of projects) {
    const at = folder ?? join(live, "projects", id), factory = crypto.randomUUID()
    db.query("INSERT INTO project VALUES(?, ?, ?, ?, ?, ?, NULL, 'set', '{}', 1, NULL)").run(id, id.toUpperCase(), at, folder ? 0 : 1, join(at, ".daychain"), `a/${id}`)
    put(join(live, metAt(join(at, ".daychain"))), JSON.stringify({ tree: join(at, ".daychain"), factory }))
    const engine = join(engineFolder(live, factory, `a/${id}`), "engine.db")
    mkdirSync(dirname(engine), { recursive: true })
    const record = new Database(engine)
    record.exec("CREATE TABLE evidence(run, file, sha256); CREATE TABLE task(n, commit_id)")
    record.query("INSERT INTO task VALUES(1, ?)").run(existsSync(at) ? git(at, "rev-parse", "HEAD") : "f".repeat(40))
    record.close()
  }
  db.close()
  return live
}
/** The parcel, and what stands in its last line. */
async function packed(live: string): Promise<{ file: string; names: string[]; about: { who?: { name: string }; left?: LeftOut[] } }> {
  const root = dirname(live), file = join(root, `parcel-${crypto.randomUUID()}`), to = openSync(file, "w"), names: string[] = []
  try { pack(live, join(root, "staging"), to, () => {}) } finally { closeSync(to) }
  const about = await readParcel(Bun.file(file).stream(), name => { names.push(name); return { write() {}, end() {} } }) as { who?: { name: string }; left?: LeftOut[] }
  return { file, names, about }
}

// ── What is in it ────────────────────────────────────────────────────────────

test("a project whose folder is away is named in the copy, and so is one that git cannot read: neither stops the others", async () => {
  const root = fresh(), here = repository(join(root, "here")), away = repository(join(root, "away")), broken = repository(join(root, "broken")), live = data([{ id: "here", folder: here }, { id: "away", folder: away }, { id: "broken", folder: broken }])
  expect((await packed(live)).about).toMatchObject({ who: { name: "Garden" } })
  expect((await packed(live)).about.left).toBeUndefined()
  renameSync(away, `${away}-disk`)
  // The branches are listed, and what they lead to is gone.
  rmSync(join(broken, ".git/objects"), { recursive: true })
  mkdirSync(join(broken, ".git/objects"))
  const { names, about } = await packed(live)
  expect(about.left?.sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual([{ id: "away", name: "AWAY", why: "away" }, { id: "broken", name: "BROKEN", why: "unreadable" }])
  expect(names.filter(name => name.endsWith("kept.json"))).toEqual(["elsewhere/here/.git.daychain/kept.json"])
  expect(leftOut(about.left!)).toContain('The project "AWAY" is not in it, because its folder is not there.')
})

test("finished work may be missing only where a project was left out, or where its own people deleted the branch", async () => {
  const root = fresh(), mine = repository(join(root, "mine")), live = data([{ id: "mine", folder: mine }])
  git(mine, "commit", "-q", "--amend", "-m", "other")
  expect((await packed(live)).about.left).toEqual([{ id: "mine", name: "MINE", why: "tidied" }])
  // The same in a folder of the factory's own is a fault, also when another project lies with a person.
  const both = data([{ id: "mine", folder: mine }])
  repository(join(both, "projects/shop"))
  const db = openServiceDb(join(both, "service.db")), at = join(both, "projects/shop")
  db.query("INSERT INTO project VALUES('shop', 'Shop', ?, 1, ?, 'a/shop', NULL, 'set', '{}', 1, NULL)").run(at, join(at, ".daychain"))
  db.close()
  put(join(both, metAt(join(at, ".daychain"))), JSON.stringify({ tree: join(at, ".daychain"), factory: "f1" }))
  const engine = join(engineFolder(both, "f1", "a/shop"), "engine.db")
  mkdirSync(dirname(engine), { recursive: true })
  const record = new Database(engine)
  record.exec(`CREATE TABLE evidence(run, file, sha256); CREATE TABLE task(n, commit_id); INSERT INTO task VALUES(1, '${"e".repeat(40)}')`)
  record.close()
  expect(packed(both)).rejects.toThrow("Finished work of Shop (eeeeeeeeee) is on no branch")
})

test("a repository of which only the newest commits were fetched is in the copy, and comes back as it was", async () => {
  const root = fresh(), whole = repository(join(root, "whole")), cut = join(root, "cut")
  for (const name of ["second", "third"]) git(whole, "commit", "-q", "--allow-empty", "-m", name)
  git(root, "clone", "-q", "--depth", "2", `file://${whole}`, cut)
  const live = data([{ id: "cut", folder: cut }]), { file, about } = await packed(live), heads = git(cut, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads"), out = join(root, "out")
  expect(about.left).toBeUndefined()
  renameSync(cut, `${cut}-gone`)
  expect((await build(Bun.file(file).stream(), out, live)).brought).toEqual(["cut"])
  const own = join(out, "projects/cut")
  expect([git(own, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads"), git(own, "log", "--format=%s"), git(own, "rev-parse", "--is-shallow-repository"), git(own, "status", "--porcelain")]).toEqual([heads, "third\nsecond", "true", ""])
  git(own, "fsck")
})

test("no sign-in and no program of a repository's settings is in the copy", () => {
  expect(["https://anna:word@host/x", "https://anna@corp:word@host:8443/x.git", "https://token@host/x?key=abc#b", "ssh://git@host/x", "git@host:x.git", "/a/b@c"].map(withoutSignIn)).toEqual(["https://host/x", "https://host:8443/x.git", "https://host/x", "ssh://host/x", "git@host:x.git", "/a/b@c"])
  const all = { "core.hookspath": "/tmp/x", "core.fsmonitor": "/tmp/x", "core.sshcommand": "/tmp/x", "core.autocrlf": "input", "credential.helper": "!cat /secret", "http.https://host/.extraheader": "AUTHORIZATION: basic QUJD", "filter.x.smudge": "/tmp/x", "include.path": "/tmp/x", "remote.origin.url": "https://anna@corp:word@host/x", "remote.origin.fetch": "+refs/heads/*:refs/remotes/origin/*", "remote.run.url": "ext::sh -c x", "url.https://t:word@host/.insteadof": "https://host/", "branch.a \"b\\.merge": "refs/heads/a", "user.name": "Anna\nB" }
  const file = join(fresh(), "config"), text = needed(Object.entries(all).map(([key, value]) => `${key}\n${value}\0`).join("") + "branch.main.rebase\0")
  writeFileSync(file, text)
  expect(/word|QUJD|\/tmp\/x|secret|ext::/.test(text)).toBe(false)
  // Git reads it back as what it was.
  expect(Bun.spawnSync(["git", "config", "--file", file, "--list", "-z"]).stdout.toString().split("\0").filter(Boolean)).toEqual(["core.autocrlf\ninput", "remote.origin.url\nhttps://host/x", "remote.origin.fetch\n+refs/heads/*:refs/remotes/origin/*", "branch.a \"b\\.merge\nrefs/heads/a", "user.name\nAnna\nB", "branch.main.rebase\ntrue"])
})

// ── A copy that somebody changed on its disk ─────────────────────────────────

test("a copy that somebody changed runs nothing and deletes nothing outside of it", async () => {
  const root = fresh(), shop = repository(join(root, "shop")), live = data([{ id: "shop", folder: shop }]), ran = join(root, "ran"), outside = join(root, "outside/file")
  put(join(shop, ".gitattributes"), "*.txt filter=x\n")
  symlinkSync(dirname(outside), join(shop, "way"))
  git(shop, "add", ".")
  git(shop, "commit", "-q", "-m", "more")
  put(outside, "kept")
  const { file } = await packed(live)
  /** The same parcel, with other words in one of its files. */
  const changed = async (name: string, to: (text: string) => string): Promise<string> => {
    const parts: Buffer[] = []
    let last: Buffer[] = []
    await readParcel(Bun.file(file).stream(), at => { last = []; const mine = last; return { write(part) { mine.push(Buffer.from(part)) }, end() { const bytes = at.endsWith(name) ? Buffer.from(to(Buffer.concat(mine).toString())) : Buffer.concat(mine); parts.push(Buffer.from(`${JSON.stringify({ name: at, bytes: bytes.length })}\n`), bytes) } } })
    const next = `${file}-${crypto.randomUUID()}`
    writeFileSync(next, Buffer.concat([...parts, Buffer.from('{"end":true}\n')]))
    return next
  }
  renameSync(shop, `${shop}-gone`)
  const evil = `[filter "x"]\n\tsmudge = touch ${ran}\n\tprocess = touch ${ran}\n[core]\n\thooksPath = ${root}\n\tfsmonitor = touch ${ran}\n\tsshCommand = touch ${ran}\n`
  const out = join(root, "out")
  await build(Bun.file(await changed("config", text => text + evil)).stream(), out, live)
  expect(readFileSync(join(out, "projects/shop/a.txt"), "utf8")).toBe("a\n")
  expect([existsSync(ran), git(join(out, "projects/shop"), "config", "--list", "--local").includes("touch")]).toEqual([false, false])
  for (const gone of ["../../../../outside/file", outside, "way/file"]) {
    const given = Bun.file(await changed("kept.json", text => JSON.stringify({ ...JSON.parse(text), gone: [gone] }))).stream()
    if (gone === "way/file") await build(given, `${out}-way`, live); else expect(build(given, `${out}-other`, live)).rejects.toThrow("cannot be used")
    await Bun.sleep(0)
    expect(readFileSync(outside, "utf8")).toBe("kept")
  }
})

test("whoever changes a copy on its disk cannot close the list again", () => {
  const root = fresh(), where = { ...places("acme", root), admin: join(root, "admin") }, folder = join(root, "copy")
  mkdirSync(where.admin)
  put(join(folder, "manifest.json"), '{"v":1}')
  expect(isOurs(where, folder)).toBe(false)
  closeList(where, folder)
  expect(isOurs(where, folder)).toBe(true)
  // Another machine has another key, and says so of the same copy.
  mkdirSync(join(root, "other"))
  expect(isOurs({ ...where, admin: join(root, "other") }, folder)).toBe(false)
  appendFileSync(join(folder, "manifest.json"), " ")
  expect(isOurs(where, folder)).toBe(false)
})

// ── Which ones go ────────────────────────────────────────────────────────────

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 27, 12)
const copy = (id: string, days: number, more: Partial<Copy> = {}): Copy => ({ id, made: NOW - days * DAY, bytes: 1, version: "1.0.0", opened: 1, wrong: null, once: true, left: [], holds: [], ...more })

test("many new copies push out none of an earlier day", () => {
  const old = Array.from({ length: 14 }, (_, n) => copy(`old${n + 1}`, n + 1)), many = Array.from({ length: 30 }, (_, n) => copy(`new${n}`, n / 1_000))
  expect(tooMany([...many, ...old], 14, NOW)).toEqual(["old14"])
  // Of an earlier day only the newest stays. Everything of the last three days does.
  expect(tooMany([copy("a", 0), copy("b", 1), copy("c", 1.1), copy("d", 5), copy("e", 5.1), copy("f", 6)], 14, NOW)).toEqual(["e"])
  expect(tooMany([copy("a", 0), copy("b", 20)], 1, NOW)).toEqual(["b"])
  // The one that opened is worth more than newer ones that nobody has opened.
  expect(tooMany([copy("a", 0, { opened: null, once: false }), copy("b", 20)], 1, NOW)).toEqual([])
})

test("one that is dated in the future neither goes nor takes the place of another", () => {
  const ahead = copy("ahead", -300)
  expect(tooMany([ahead, copy("now", 0), copy("old", 10), copy("older", 11)], 2, NOW)).toEqual(["older"])
  // The clock of this machine was set back: all of them look like that, and the one that was just made is there as well.
  expect(tooMany([copy("c", -3), copy("b", -4), copy("a", -5), copy("just", 0)].sort((a, b) => b.made - a.made), 1, NOW)).toEqual([])
})

test("the last copy that has a project stays for as long as newer ones are without it", () => {
  const left: LeftOut[] = [{ id: "mine", name: "Mine", why: "away" }], old = [copy("d", 20, { holds: ["mine"] }), copy("e", 21, { holds: ["mine"] })]
  expect(tooMany([copy("a", 0, { left }), copy("b", 10, { left }), ...old], 1, NOW)).toEqual(["b", "e"])
  // It is in the newest again.
  expect(tooMany([copy("a", 0, { holds: ["mine"] }), copy("b", 10, { left }), ...old], 1, NOW)).toEqual(["b", "d", "e"])
})

test("of those that never opened only the newest stays, and one that was whole once stays for whoever wants to look at it", () => {
  const never = (id: string, days: number) => copy(id, days, { opened: null, wrong: "It does not open.", once: false })
  expect(tooMany([never("x", 0), never("y", 0.1), never("z", 1), copy("a", 2)], 14, NOW)).toEqual(["y", "z"])
  expect(tooMany([copy("a", 0), copy("b", 0.5, { opened: null, wrong: "changed" }), copy("c", 1)], 14, NOW)).toEqual([])
  expect(tooMany([copy("a", 0), copy("b", 0.5, { opened: null, wrong: "changed" })], 1, NOW)).toEqual(["b"])
})

test("a copy from elsewhere or of a newer version is refused before anything is stopped, and is not called damaged", () => {
  const root = fresh(), server = places("acme", root), computer = { ...server, user: "daychain-This computer" }
  mkdirSync(server.program, { recursive: true })
  symlinkSync("versions/1.0.0", join(server.program, "current"))
  expect([notHere({ factory: "acme", version: "1.0.0" }, server), notHere({ factory: undefined, version: "0.9.0" }, server)]).toEqual([null, null])
  expect(notHere({ factory: "This computer", version: "1.0.0" }, server)).toContain("made on a computer")
  expect(notHere({ factory: "acme", version: "1.0.0" }, computer)).toContain("made on a server")
  expect(notHere({ factory: "other", version: "1.0.0" }, server)).toContain('the factory "other"')
  expect(notHere({ factory: "acme", version: "1.4.0" }, server)).toContain("This copy is from Daychain 1.4.0")
  expect(copiesIn(server)).toEqual([])
})

// ── The data moves in ────────────────────────────────────────────────────────

test("the power goes at any step while the state folder moves in: the next start finds the data", () => {
  class Out extends Error {}
  for (let kill = 0, done = false; !done; kill++) for (const madeBetween of [false, true]) {
    const root = fresh(), home = join(root, "state"), keep = keepOf(home), said = () => readFileSync(join(home, "control.db"), "utf8")
    put(join(home, "control.db"), "the record")
    mkdirSync(keep)
    symlinkSync(home, join(keep, "live"))
    let left = kill
    try { moveIn(keep, () => { if (left-- === 0) throw new Out() }); done = true } catch (error) { if (!(error instanceof Out)) throw error }
    // Something that knows nothing of it was started first and made an empty folder.
    if (madeBetween && !existsSync(home) && !lstatSync(home, { throwIfNoEntry: false })) mkdirSync(home)
    finishMove(keep)
    expect({ kill, madeBetween, said: said(), live: pointsAt(join(keep, "live")), home: pointsAt(home) }).toEqual({ kill, madeBetween, said: "the record", live: "data-1", home: join(keep, "live") })
  }
})

test("state and state.keep were moved to another place: the data is found there, moved in or not", () => {
  for (const inside of [false, true]) {
    const root = fresh(), home = join(root, "a/state"), then = join(root, "b/state")
    put(join(home, "control.db"), "the record")
    mkdirSync(keepOf(home))
    symlinkSync(home, join(keepOf(home), "live"))
    if (inside) moveIn(keepOf(home))
    renameSync(join(root, "a"), join(root, "b"))
    finishMove(keepOf(then))
    expect([inside, readFileSync(join(then, "control.db"), "utf8"), realpathSync(join(keepOf(then), "live"))]).toEqual([inside, "the record", inside ? join(keepOf(then), "data-1") : then])
    moveIn(keepOf(then))
    expect([readFileSync(join(then, "control.db"), "utf8"), readlinkSync(then), homeOf(keepOf(then))]).toEqual(["the record", join(keepOf(then), "live"), then])
  }
  // Nothing was begun, and the owner threw the state folder away to begin anew: that is no reason to stop.
  const root = fresh(), home = join(root, "state")
  mkdirSync(keepOf(home))
  point(join(keepOf(home), "live"), home)
  finishMove(keepOf(home))
  expect(readdirSync(root)).toEqual(["state.keep"])
})
