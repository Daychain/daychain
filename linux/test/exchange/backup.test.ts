import { Database } from "bun:sqlite"
import { expect, setDefaultTimeout, test } from "bun:test"
import { createHash } from "node:crypto"
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { checkDatabase, putBack, save } from "../../src/backup/databases"
import { readManifest } from "../../src/backup/manifest"
import { pack } from "../../src/backup/pack"
import { readParcel } from "../../src/backup/parcel"
import { survey } from "../../src/backup/survey"
import { build } from "../../src/restore/build"
import { each } from "./many"
import type { World } from "./world"

setDefaultTimeout(90_000)
const git = (folder: string, ...words: string[]) => Bun.spawnSync(["git", "-C", folder, ...words]).stdout.toString().trim()

/** Only from the files of the backup itself, without the program that made it. */
function whole(folder: string): { steps: number; proofs: number; commits: number } {
  const files = join(folder, "files"), list = readManifest(folder)
  const found = readdirSync(files, { recursive: true, withFileTypes: true }).filter(item => item.isFile()).map(item => join(item.parentPath, item.name).slice(files.length + 1)).sort()
  expect(Object.keys(list.files).sort()).toEqual(found)
  for (const name of found) expect(createHash("sha256").update(readFileSync(join(files, name))).digest("hex")).toBe(list.files[name]!.sha256)
  const engine = new Database(join(files, "engines/acme/engine.db"), { readonly: true }), second = new Database(join(files, "second.db"), { readonly: true })
  checkDatabase(join(files, "engines/acme/engine.db"), "engine.db")
  const proofs = engine.query("SELECT run, sha256 FROM evidence").all() as { run: string; sha256: string }[]
  for (const { run, sha256 } of proofs) expect(createHash("sha256").update(readFileSync(join(files, "engines/acme/evidence", run, "seen.txt"))).digest("hex")).toBe(sha256)
  const copy = mkdtempSync(join(tmpdir(), "dx-clone-"))
  Bun.spawnSync(["git", "clone", "-q", "--bare", join(files, "projects/shop/.git.daychain/bundle"), copy])
  const commits = (engine.query("SELECT commit_id AS id FROM task").all() as { id: string }[]).map(row => row.id)
  for (const commit of commits) expect(git(copy, "cat-file", "-t", commit)).toBe("commit")
  rmSync(copy, { recursive: true, force: true })
  const count = (db: Database) => db.query("SELECT coalesce(max(n), 0) AS most, count(*) AS n FROM step").get() as { most: number; n: number }
  const { most, n } = count(engine)
  expect(n).toBe(most)
  // It is written second, so a power cut may have left out one there.
  expect(count(second).most).toBeGreaterThan(0)
  const steps = { steps: n, proofs: proofs.length, commits: commits.length }
  engine.close()
  second.close()
  return steps
}
const ready = async (world: World, steps = 90) => { await world.start(); await world.until(state => state !== null); await world.works(steps) }

test("a backup of a factory that writes all the time is whole", async () => {
  await each([null], async (_, world) => {
    await ready(world)
    const before = world.done().length, { code, data } = await world.command({ do: "backup" }), after = world.done().length
    expect(code).toBe(0)
    // It did work on meanwhile, or this would prove nothing.
    expect(after).toBeGreaterThan(before)
    const found = whole(String(data["folder"]))
    expect(found.steps).toBeGreaterThanOrEqual(before)
    expect(found.commits).toBeGreaterThan(0)
    expect(found.proofs).toBeGreaterThan(10)
    expect(statSync(String(data["folder"])).mode & 0o777).toBe(0o700)
    await world.works()
    expect(world.left()).toEqual([])
  })
})

test("killed after every step, only a whole backup has a name, and the next one clears up", async () => {
  await each(["folder", "file second.db", "file config.json", "files", "compared", "list", "named"], async (die, world, index) => {
    await ready(world, 45)
    const first = await world.command({ do: "backup" }), one = String(first.data["folder"]), before = readFileSync(join(one, "manifest.json"), "utf8")
    expect((await world.command({ do: "backup", die })).killed).toBe(true)
    if (index % 2) await world.reboot()
    for (const name of readdirSync(world.where.backups).filter(name => !name.endsWith(".partial"))) whole(join(world.where.backups, name))
    expect(readdirSync(world.where.backups).filter(name => !name.endsWith(".partial"))).toHaveLength(die === "named" ? 2 : 1)
    await world.until(state => state !== null)
    const next = await world.command({ do: "backup" })
    expect(next.code).toBe(0)
    whole(String(next.data["folder"]))
    expect(world.left()).toEqual([])
    expect(readFileSync(join(one, "manifest.json"), "utf8")).toBe(before)
  })
})

test("when it cannot be whole there is none, and it says why", async () => {
  await each([null], async (_, world) => {
    await ready(world, 10)
    const live = world.live(), refuse = async (why: string, order: { full?: string; free?: number } = {}) => {
      const { code, said, data } = await world.command({ do: "backup", ...order })
      expect({ why, code }).toEqual({ why, code: 1 })
      expect(said).toContain(why)
      expect(data["error"]).toContain(why)
      expect(readdirSync(world.where.backups)).toEqual([])
      expect(world.left()).toEqual([])
    }
    await refuse("The disk is full.", { full: "files" })
    await refuse("The disk is full.", { full: "list" })
    await refuse("not enough disk space", { free: 1000 })
    symlinkSync("/etc/hosts", join(live, "hosts"))
    // What happened stands first, in words for everybody, and the name of the link at the end for who takes it away.
    await refuse("Something in the factory's data is a link to another place.")
    await refuse("The link is hosts.")
    rmSync(join(live, "hosts"))
    const stray = new Database(join(live, "odd.sqlite"))
    stray.exec("CREATE TABLE a(b)")
    stray.close()
    await refuse('without ".db" at its end')
    rmSync(join(live, "odd.sqlite"))
    const proof = join(live, "engines/acme/evidence/run-5/seen.txt"), right = readFileSync(proof, "utf8")
    appendFileSync(proof, "x")
    await refuse("run-5/seen.txt is missing or was changed")
    writeFileSync(proof, right)
    expect((await world.command({ do: "backup" })).code).toBe(0)
  })
})

test("a merge while the record is copied means again, and one after that is left out", () => {
  const root = mkdtempSync(join(tmpdir(), "dx-move-")), live = join(root, "live"), shop = join(live, "projects/shop"), path = process.env["PATH"]!, real = Bun.which("git")!
  const commit = (name: string) => `"${real}" -C "${shop}" -c user.name=a -c user.email=a@example.com commit -q --allow-empty -m ${name}`
  try {
    mkdirSync(shop, { recursive: true })
    mkdirSync(join(root, "bin"))
    git(shop, "init", "-q", "-b", "main")
    Bun.spawnSync(["sh", "-c", `${commit("first")}; "${real}" -C "${shop}" tag -a -m note v1 2>/dev/null; "${real}" -C "${shop}" branch side`], { env: { ...process.env, GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.com" } })
    // The second look, after the record was copied, finds a new merge. So does the bundle.
    writeFileSync(join(root, "bin/git"), `#!/bin/sh
case "$*" in
  *for-each-ref*objectname*) echo x >> "${root}/looks"; [ "$(wc -l < "${root}/looks")" -eq 2 ] && ${commit("second")} ;;
  *" bundle "*) ${commit("third")} ;;
esac
exec "${real}" "$@"
`, { mode: 0o755 })
    process.env["PATH"] = `${join(root, "bin")}:${path}`
    let again = 0
    const to = openSync(join(root, "parcel"), "w")
    pack(live, join(root, "staging"), to, () => { again++ })
    closeSync(to)
    process.env["PATH"] = path
    expect(again).toBe(1)
    expect(existsSync(join(root, "staging"))).toBe(false)
    expect(git(shop, "log", "--format=%s", "main")).toBe("third\nsecond\nfirst")
    const out = join(root, "out")
    return build(Bun.file(join(root, "parcel")).stream(), out, live).then(() => {
      const copy = join(out, "projects/shop")
      expect(git(copy, "log", "--format=%s", "main")).toBe("second\nfirst")
      expect(git(copy, "for-each-ref", "--format=%(refname)")).toBe("refs/heads/main\nrefs/heads/side\nrefs/tags/v1")
      expect(git(copy, "cat-file", "-t", "v1")).toBe("tag")
      expect(git(copy, "status", "--porcelain")).toBe("")
    }).finally(() => rmSync(root, { recursive: true, force: true }))
  } catch (error) { process.env["PATH"] = path; rmSync(root, { recursive: true, force: true }); throw error }
})

test("nothing arrives half: a parcel without its end, or with a name that leads out of its folder, is refused", async () => {
  const given = async function* (text: string) { for (const part of text.match(/[^]{1,7}/g) ?? []) yield Buffer.from(part) }, names: string[] = []
  const read = (text: string) => readParcel(given(text), name => { names.push(name); return { write() {}, end() {} } })
  await read('{"name":"a/b","bytes":3}\nabc{"name":"c","bytes":0}\n{"end":true}\n')
  expect(names).toEqual(["a/b", "c"])
  for (const text of ["", '{"name":"a","bytes":3}\nabc', '{"name":"a","bytes":3}\nab', '{"end":true}\nmore', "hello\n", "x".repeat(20_000), ...["../a", "/a", "a/../b", "a//b", ".", "", "a\\u0000b"].map(name => `{"name":"${name}","bytes":0}\n{"end":true}\n`)]) expect(read(text)).rejects.toThrow()
})

test("databases that are put back are old together, wherever it was interrupted", () => {
  const root = mkdtempSync(join(tmpdir(), "dx-back-")), live = join(root, "live"), saved = join(root, "before-1"), names = ["one.db", "engines/a/engine.db"]
  const write = (name: string, value: string) => { mkdirSync(join(live, name, ".."), { recursive: true }); const db = new Database(join(live, name)); db.exec(`PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS t(v); DELETE FROM t; INSERT INTO t VALUES('${value}')`); return db }
  const read = (name: string) => { const db = new Database(join(live, name)); try { return (db.query("SELECT v FROM t").get() as { v: string }).v } finally { db.close() } }
  class Killed extends Error {}
  try {
    for (let kill = 0, done = false; !done; kill++) {
      rmSync(root, { recursive: true, force: true })
      for (const name of names) write(name, "old").close()
      save(live, saved)
      // The new version changes all, leaves journals behind as a killed one does, and makes a database of its own.
      for (const name of [...names, "new.db", "engines/a/context.db"]) {
        const db = write(name, "new"), files = ["", "-wal"].map(tail => ({ file: join(live, name + tail), bytes: readFileSync(join(live, name + tail)) }))
        db.close()
        for (const { file, bytes } of files) writeFileSync(file, bytes)
      }
      for (let left = kill; ;) try { putBack(saved, live, () => { if (left-- === 0) throw new Killed() }); done = left >= 0; break } catch (error) { if (!(error instanceof Killed)) throw error; left = Infinity }
      expect(names.map(read)).toEqual(["old", "old"])
      expect(existsSync(join(live, "new.db")) || existsSync(join(live, "engines/a/context.db"))).toBe(false)
      // The factory works again, and somebody ends the same update a second time.
      write("later.db", "later").close()
      write("one.db", "later").close()
      putBack(saved, live)
      expect([read("later.db"), read("one.db")]).toEqual(["later", "later"])
      if (kill > 20) throw new Error("It never ends.")
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})

// On a Mac Codex has its folder in the data folder of the factory. Its sign-in is that of a person, its records are none of the factory's, and
// while it runs it keeps links to itself there. Each of these stopped every copy from the first task on.
test("the folder that a model program keeps for itself is in no copy, and its sign-in stays when one is put back", async () => {
  const root = mkdtempSync(join(tmpdir(), "dx-codex-")), live = join(root, "live"), back = join(root, "back")
  try {
    for (const file of ["config.json", "codex/auth.json", "codex/state_5.sqlite", "projects/codex/a.txt"]) { mkdirSync(dirname(join(live, file)), { recursive: true }); writeFileSync(join(live, file), "{}") }
    mkdirSync(join(live, "codex/tmp/arg0-macos/codex-arg0a"), { recursive: true })
    symlinkSync("/usr/bin/true", join(live, "codex/tmp/arg0-macos/codex-arg0a/apply_patch"))
    const control = new Database(join(live, "control.db"))
    control.exec("CREATE TABLE a(b)")
    control.close()
    expect(survey(live)).toEqual({ databases: ["control.db"], repositories: [], links: [], files: ["config.json", "projects/codex/a.txt"] })

    const to = openSync(join(root, "parcel"), "w")
    pack(live, join(root, "staging"), to)
    closeSync(to)
    // Somebody signed in to Codex on this computer. That is no part of the factory's past, and it is still so afterwards.
    writeFileSync(join(live, "codex/auth.json"), "the sign-in of today")
    await build(Bun.file(join(root, "parcel")).stream(), back, live)
    expect(readFileSync(join(back, "codex/auth.json"), "utf8")).toBe("the sign-in of today")
    expect(statSync(join(back, "codex/auth.json")).mode & 0o777).toBe(0o600)
    expect(readdirSync(join(back, "codex"))).toEqual(["auth.json"])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("everything in the data folder counts unless it can be made again or is a key", () => {
  const root = mkdtempSync(join(tmpdir(), "dx-look-"))
  try {
    for (const file of ["control.db", "control.db-wal", "config.json", "desktop.token", "holds/update", "something/new.bin", "cache/CACHEDIR.TAG", "cache/big", "engines/a/engine.db", "engines/a/context.db", "engines/a/work/x", "engines/a/turns/y", "engines/a/git/z", "engines/a/memory/m.md", "engines/a/evidence/r/f", "projects/shop/.git/HEAD", "projects/shop/a.txt", "work/kept", "vault/vault.sealed", "vault/vault.key", "vault/vault.key.0a1b", "something/vault.key"]) { mkdirSync(join(root, file, ".."), { recursive: true }); writeFileSync(join(root, file), "") }
    const { databases, repositories, files, links } = survey(root)
    expect({ databases, repositories, links, files: files.sort() }).toEqual({ databases: ["control.db", "engines/a/engine.db"], repositories: ["projects/shop"], links: [], files: ["config.json", "engines/a/evidence/r/f", "engines/a/memory/m.md", "something/new.bin", "something/vault.key", "vault/vault.sealed", "work/kept"] })
  } finally { rmSync(root, { recursive: true, force: true }) }
})
