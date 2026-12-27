// What the service decides about copies: whose they are, when one is due, what is told as trouble, and what an owner reads before a copy is put back or a
// version is taken. Nothing is copied here: the machine is played. That it is done is tried with real programs in the files beside this one.

import { Database } from "bun:sqlite"
import { afterAll, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { asksIn, writeKnown } from "../../../linux/src/asked/ask"
import type { Copy } from "../../../linux/src/backup/copies"
import { keepOf } from "../../../linux/src/backup/home"
import { lock, newWord, unlock, WORD_FILE } from "../../../linux/src/backup/word"
import { olderThan } from "../../../linux/src/program/newest"
import { point, pointsAt } from "../../../linux/src/update/files"
import type { KeyPlace } from "../../../vault/contract"
import { EMPTY, newKeyBytes, seal } from "../../../vault/src/sealed"
import { byProject } from "../../src/backup/since"
import { CLOSED, fitWord, keysHere, type Keys } from "../../src/backup/word"
import { loadConfig } from "../../src/config"
import { copiesOf, waits, withKeys } from "../../src/update/copies"
import type { Frame, KeepingOptions } from "../../src/update/frame"
import { computerHere, type CopyHere, type Machine, serverHere } from "../../src/update/machine"
import { computer, folderOn, prepare } from "../../src/update/places"

const roots: string[] = [], HOUR = 3_600_000, DAY = 24 * HOUR, NOW = Date.UTC(2027, 0, 20, 12), ME = "k".repeat(43), GARDEN = "g".repeat(43)
afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }) })
const fresh = (): string => { const root = mkdtempSync(join(tmpdir(), "dx-copies-")); roots.push(root); return root }
const it = (id: string, more: Partial<CopyHere> = {}): CopyHere => ({ id, name: id, made: NOW - DAY, bytes: 1_000, version: "0.4.0", opened: NOW - DAY, wrong: null, in: "/copies", own: true, ours: true, left: [], ...more })
type Put = { id: string; what: string; next: string; fix: string | null }

/** The part of the service that this is about, with a clock that goes only when the test says so. */
function service(copies: CopyHere[], more: { kind?: Machine["kind"]; cannot?: string | null; keys?: Keys; fails?: string; kept?: number } = {}) {
  const trouble = new Map<string, Put>(), service = new Database(":memory:"), store = new Database(":memory:"), jobs: Promise<unknown>[] = [], asked: string[] = []
  service.run("CREATE TABLE project(id TEXT, name TEXT, folder TEXT, ours INTEGER, made INTEGER, archived INTEGER)")
  store.run("CREATE TABLE task(workstream TEXT, status TEXT, commit_id TEXT, updated INTEGER)")
  const at = { now: NOW, cannot: more.cannot ?? null, fails: more.fails ?? null, keys: more.keys ?? "none" as Keys, fitted: 0 }
  const machine = { kind: more.kind ?? "computer", data: "/keep", goOn: "Nothing starts until an owner presses Go on in the app.", cannot: () => at.cannot, copies: () => copies, into: () => "/copies", wayBack: () => null, notHere: (copy: Copy) => (copy.version > "0.5" ? `This copy is from Daychain ${copy.version}.` : null), look() {}, clear() {}, hand() {} } as unknown as Machine
  const o = {
    key: ME, version: "0.4.0", now: () => at.now, settings: { now: () => ({ zone: "UTC", copiesKept: more.kept ?? 14, copiesIn: null }) }, log: { add() {} }, troubles: { put: (one: Put) => void trouble.set(one.id, one), clear: (id: string) => void trouble.delete(id) },
    records: { service, store: { all: (sql: string, ...given: any[]) => store.query(sql).all(...given), one: (sql: string, ...given: any[]) => store.query(sql).get(...given) } }, keys: { now: async () => at.keys, fit: async () => void at.fitted++ },
  } as unknown as KeepingOptions
  const work = { say() {}, stays() {}, signal: new AbortController().signal }
  const frame: Frame = {
    o, machine, ending: new AbortController().signal, doing: () => null, during: (_, work) => work(), when: time => new Date(time).toISOString().slice(0, 10), possible: () => at.cannot, cannotLeave: () => null,
    ask: (word, extra) => ({ v: 1, id: word, word, at: at.now, ...extra }), job: (name, _by, _what, make) => { asked.push(name); const done = make(work as never, () => ({}) as never); jobs.push(done.catch(() => {})); return { data: {} as never, job: "job_1" } },
    aside: async () => { if (at.fails) throw new Error(at.fails); return { v: 1, says: "The copy is made.", part: 1, ended: 1, result: { opened: true, keys: at.keys === "none" ? "none" : "with-word" }, error: null } },
    exchange: async () => { throw new Error("not here") }, trial: (would, why) => ({ would, possible: why === null, costs: null, files: [], ...(why === null ? {} : { why }) }),
  }
  const mine = copiesOf(frame), call = async (name: string, input: object = {}, caller: object = { kind: "person" }): Promise<any> => await (mine.handlers as any)[name].run(input, { caller })
  return { ...mine, at, trouble, asked, service: { service, store }, call, would: async (name: string, input: object): Promise<any> => await (mine.handlers as any)[name].would(input, { caller: { kind: "person" } }), idle: async () => { await Promise.all(jobs) } }
}

// ── Whose copy it is ─────────────────────────────────────────────────────────

test("the copies of another factory on the same disk do not count as ours", async () => {
  const theirs = it("2027-01-19-030000", { own: false, in: "/other", who: { name: "Garden shop", key: GARDEN } }), s = service([theirs])
  // It has none of its own, so one is made, however good the other one is.
  s.at.now += 20 * 60_000
  s.round()
  expect(s.asked).toEqual(["backups.create"])
  await s.idle()
  expect((await s.call("backups.list")).items).toMatchObject([{ id: theirs.id, of: "Garden shop", where: `/other/${theirs.id}` }])
  // Neither do they comfort whoever has a copy that fails, or deletes the last one.
  const failing = service([theirs], { fails: "The disk is gone." })
  await expect(failing.copy({ say() {}, signal: new AbortController().signal } as never)).rejects.toThrow("gone")
  expect(failing.trouble.get("copies")!.next).toContain("There is no good copy yet.")
  const mine = it("2027-01-20-030000"), both = service([mine, theirs])
  expect((await both.would("backups.remove", { backup: mine.id })).would.at(-1)).toContain("It is the only good copy.")
  expect((await both.would("backups.remove", { backup: theirs.id })).would.join(" ")).toMatch(/It is a copy of "Garden shop" and not of this one\. .*One other copy of this factory stays/)
  expect((await both.call("backups.list")).items[0]).not.toHaveProperty("of")
})

test("two factories on one disk each see their own", () => {
  const root = fresh(), disk = join(root, "disk"), other = folderOn(disk, GARDEN), home = join(root, "state")
  const put = (folder: string, id: string): void => { mkdirSync(join(folder, id, "files"), { recursive: true }); writeFileSync(join(folder, id, "manifest.json"), JSON.stringify({ v: 1, factory: "This computer", made: NOW, version: "0.4.0", secrets: [], files: {} })) }
  put(other, "2027-01-19-030000")
  const machine = computerHere({ home, version: "0.4.0", key: ME, copies: () => disk })
  expect(machine.copies().map(({ id, own }) => [id, own])).toEqual([[`2027-01-19-030000.${other.slice(-8)}`, false]])
  put(machine.into(), "2027-01-20-030000")
  put(join(keepOf(home), "backups"), "2027-01-18-030000")
  expect(machine.copies().map(({ id, own }) => [id, own]).sort()).toEqual([["2027-01-18-030000", true], [`2027-01-19-030000.${other.slice(-8)}`, false], ["2027-01-20-030000", true]])
  // Both begin at the same hour of the night, so two copies can have the same name. What an owner chooses is still the one that they chose.
  put(machine.into(), "2027-01-19-030000")
  const same = machine.copies().filter(({ name }) => name === "2027-01-19-030000")
  expect([same.length, new Set(same.map(({ id }) => id)).size]).toEqual([2, 2])
  expect(same.find(({ own }) => own)).toMatchObject({ id: "2027-01-19-030000", in: machine.into() })
})

test("a copy of a lost computer is found by the name of its folder, as long as that names only one", async () => {
  const theirs = it("2027-01-19-030000.0cfdb7c7", { name: "2027-01-19-030000", own: false, who: { key: GARDEN, name: "Garden shop" } }), other = { ...theirs, id: "2027-01-19-030000.1a2b3c4d" }
  const says = async (copies: CopyHere[], backup: string): Promise<string> => (await service(copies).would("backups.restore", { backup })).would.join("\n")
  expect(await says([theirs], theirs.name)).toContain('This is a copy of "Garden shop" and not of this factory.')
  expect(await says([it(theirs.name), theirs], theirs.name)).not.toContain("not of this factory")
  expect(await says([it(theirs.name), theirs], theirs.id)).toContain('This is a copy of "Garden shop" and not of this factory.')
  expect(says([theirs, other], theirs.name)).rejects.toThrow("There is no such copy.")
})

test("before a copy is put back an owner reads whose it is, who wrote its list, what is missing and what becomes of each project", async () => {
  const id = "2027-01-19-030000", mine = service([it(id, { ours: false, left: [{ id: "bulbs", name: "Bulbs", why: "away" }] })])
  for (const [name, ours] of [["Garden shop", 1], ["Mine", 0], ["Quiet", 1]] as const) mine.service.service.query("INSERT INTO project VALUES(?, ?, '/x', ?, 1, NULL)").run(name, name, ours)
  for (const [project, status, commit, at] of [["Garden shop", "done", "abc", NOW], ["Garden shop", "done", "", NOW], ["Garden shop", "done", "old", NOW - 2 * DAY], ["Mine", "done", "abc", NOW]] as const) mine.service.store.query("INSERT INTO task VALUES(?, ?, ?, ?)").run(project, status, commit, at)
  const trial = await mine.would("backups.restore", { backup: id }), text = trial.would.join("\n")
  expect(trial.possible).toBe(true)
  for (const part of ['In "Garden shop" 1 change that was merged since then is set aside too.', 'In "Mine" the code stays as it is, because it lies in a folder outside of the factory.', "What was sent to another place, such as GitHub, stays there.", 'The project "Bulbs" is not in it, because its folder is not there.', "Nobody can tell who wrote the list of this copy", "an owner presses Go on"]) expect(text).toContain(part)
  expect(text).not.toMatch(/Quiet|presses Continue|merged stays in the repositories/)

  const theirs = await service([it(id, { own: false, who: { name: "Garden shop", key: GARDEN } })]).would("backups.restore", { backup: id })
  expect(theirs.would[0]).toMatch(/^This is a copy of "Garden shop" and not of this factory\. .* When the other one still runs somewhere, there are two with one identity/)
  expect((await service([it(id, { own: false })]).would("backups.restore", { backup: id })).would[0]).toStartWith("This is a copy of another factory and not of this factory.")
  // One that this version cannot read is not begun, and nobody calls it damaged.
  const newer = service([it(id, { version: "0.6.0" })])
  expect(await newer.would("backups.restore", { backup: id })).toMatchObject({ possible: false, why: "This copy is from Daychain 0.6.0." })
  for (const name of ["backups.restore", "backups.check"]) await expect(newer.call(name, { backup: id })).rejects.toThrow("This copy is from Daychain 0.6.0.")
  expect(newer.asked).toEqual([])
})

test("many projects are counted and not all named", () => {
  const { service: records } = service([])
  for (let n = 0; n < 12; n++) { records.service.query("INSERT INTO project VALUES(?, ?, '/x', 1, ?, NULL)").run(`p${n}`, `P${n}`, n); records.store.query("INSERT INTO task VALUES(?, 'done', 'abc', ?)").run(`p${n}`, NOW) }
  const said = byProject(NOW - 1, { service: records.service, store: { all: (sql: string, ...given: any[]) => records.store.query(sql).all(...given) } as never })
  expect(said).toHaveLength(10)
  expect(said[8]).toBe("In four more projects merged changes are set aside too.")
})

// ── When one is made ─────────────────────────────────────────────────────────

test("a copy that is dated later than now is no reason to make none, and is told", async () => {
  const ahead = it("2028-01-20-030000", { made: NOW + 365 * DAY }), s = service([ahead, it("2027-01-18-030000", { made: NOW - 2 * DAY })])
  s.at.now += 20 * 60_000
  s.round()
  expect(s.asked).toEqual(["backups.create"])
  await s.idle()
  expect(s.trouble.get("copies:ahead")).toMatchObject({ what: expect.stringContaining("made on 2028-01-20, and that is still to come"), fix: expect.stringContaining(ahead.id) })
})

test("after each failure it waits longer, up to a day, and after a good one no longer", async () => {
  expect([0, 1, 2, 3, 4, 5, 6, 20].map(failed => waits(failed) / HOUR)).toEqual([1, 1, 2, 4, 8, 16, 24, 24])
  const s = service([], { fails: "The disk is full." }), tries = async (hours: number): Promise<number> => { s.asked.length = 0; for (let n = 0; n < hours * 4; n++) { s.at.now += HOUR / 4; s.round(); await s.idle() } return s.asked.length }
  // Every hour it would be 48.
  expect(await tries(48)).toBeLessThanOrEqual(7)
  expect(s.trouble.get("copies")!.next).toContain("It is tried again in 24 hours. There is no good copy yet.")
  s.at.fails = null
  expect(await tries(25)).toBeGreaterThan(0)
  expect(s.trouble.has("copies")).toBe(false)
  s.at.fails = "The disk is full."
  await tries(1)
  expect(s.trouble.get("copies")!.next).toContain("It is tried again in an hour.")
})

test("a program cannot fill the disk with copies, and a person still can make one", async () => {
  const day = [1, 5, 9, 13].map(hours => it(`2027-01-20-0${String(hours).padStart(2, "0")}000`, { made: NOW - hours * HOUR })), s = service(day)
  await expect(s.call("backups.create", {}, { kind: "program" })).rejects.toMatchObject({ code: "limit", retry: 11 * 3_600, message: expect.stringContaining("There are 4 copies of the last day already") })
  await s.call("backups.create")
  expect(s.asked).toEqual(["backups.create"])
  await service(day.slice(1)).call("backups.create", {}, { kind: "program" })
})

// ── What is wrong ────────────────────────────────────────────────────────────

test("a project that is not in the last copy is told until it is in one again", async () => {
  const copies = [it("2027-01-20-030000", { left: [{ id: "bulbs", name: "Bulbs", why: "away" }, { id: "tidy", name: "Tidy", why: "tidied" }] })], s = service(copies)
  await s.watch()
  expect(s.trouble.get("copies:left")!.what).toContain('The project "Bulbs" is not in it, because its folder is not there.')
  // Finished work whose branch somebody tidied away is nothing that anybody can put right.
  expect(s.trouble.get("copies:left")!.what).not.toContain("Tidy")
  expect((await s.call("backups.list")).items[0].missing).toContain("Tidy")
  copies.unshift(it("2027-01-20-040000", { made: NOW }))
  await s.watch()
  expect([...s.trouble.keys()]).toEqual([])
  // While the disk is away nothing about its copies is known, and that is no reason to say that all is well.
  copies.shift()
  await s.watch()
  copies.shift()
  s.at.cannot = "The folder for the copies is not there."
  await s.watch()
  expect([...s.trouble.keys()]).toEqual(["copies:left"])
})

test("closed keys are told, with the copy and at the end of putting one back, until they open", async () => {
  const s = service([it("2027-01-20-030000")], { keys: "closed" })
  await s.watch()
  expect(s.trouble.get("copies:keys")).toMatchObject({ kind: "model-key", fix: expect.stringContaining("daychain backups:open-keys") })
  expect((await s.copy({ say() {}, signal: new AbortController().signal } as never)).says).toBe(`The copy is made. ${CLOSED}`)
  expect(s.at.fitted).toBe(1)
  // The keychain does not answer: nobody can tell, so nothing about it changes.
  s.at.keys = "unknown"
  await s.watch()
  expect(s.trouble.has("copies:keys")).toBe(true)
  s.at.keys = "open"
  await s.watch()
  expect(s.trouble.has("copies:keys")).toBe(false)
  // Whoever put the copy back could not see whether the vault opens. The service that comes up can.
  const said = { v: 1 as const, says: "The factory is back at the copy.", part: 1, ended: 1, result: { keysLost: false }, error: null }
  expect(withKeys(said, "closed")).toMatchObject({ says: `The factory is back at the copy. ${CLOSED}`, result: { keysLost: true } })
  expect(withKeys({ ...said, result: { keysLost: true } }, "open")).toMatchObject({ says: said.says, result: { keysLost: false } })
  expect(withKeys(said, "unknown")).toEqual(said)
})

test("a recovery word for an earlier key goes out of the way, and one that may still open the vault stays", async () => {
  const folder = fresh(), first = newKeyBytes(), second = newKeyBytes(), word = newWord(), log = { add() {} } as never, sealed = join(folder, "vault.sealed"), file = join(folder, WORD_FILE)
  let here: Uint8Array | null = first
  const key = (): KeyPlace => ({ kind: "file", read: async () => here, write: async () => {} }) as unknown as KeyPlace, fit = () => fitWord({ folder, key, log })
  writeFileSync(sealed, seal(EMPTY, first))
  writeFileSync(file, lock(first, word))
  await fit()
  expect(existsSync(file)).toBe(true)
  expect(await keysHere({ folder, key })()).toBe("open")
  // A copy of another computer: the vault does not open here, and only the word can change that.
  here = second
  await fit()
  expect(existsSync(file)).toBe(true)
  const keys = keysHere({ folder, key })
  expect(await keys()).toBe("closed")
  // Now the vault is locked with the new key.
  writeFileSync(sealed, seal(EMPTY, second))
  expect(await keys()).toBe("open")
  await fit()
  expect(existsSync(file)).toBe(false)
  // It is kept beside it: a vault that was set aside may still need it.
  const [aside] = readdirSync(folder).filter(name => name.startsWith(`${WORD_FILE}.before-`))
  expect(Buffer.from(unlock(JSON.parse(readFileSync(join(folder, aside!), "utf8")), word)!).equals(Buffer.from(first))).toBe(true)
  writeFileSync(file, "{")
  await fit()
  expect(await keysHere({ folder: fresh(), key })()).toBe("none")
})

// ── The places of a computer and of a server ─────────────────────────────────

test("a version to go back to is not offered any more after a week, also when the list of the server is old", () => {
  const data = join(fresh(), "acme"), known = (at: number): void => writeKnown(data, { v: 1, backups: "/var/backups/daychain/acme", copies: [], wayBack: { version: "0.3.0", at } })
  mkdirSync(asksIn(data), { recursive: true })
  const machine = serverHere(join(data, "live"), "0.4.0")
  known(Date.now() - 6 * DAY)
  expect([machine.wayBack()?.version, machine.cannot("back")]).toEqual(["0.3.0", null])
  known(Date.now() - 8 * DAY)
  expect([machine.wayBack(), machine.cannot("back")]).toEqual([null, expect.stringContaining("There is no version to go back to.")])
})

test("the place beside the data is made again and again, also when its link leads nowhere", () => {
  const root = fresh(), home = join(root, "state"), where = computer(home), live = join(where.data, "live")
  mkdirSync(home)
  prepare(home, where, "0.4.0")
  expect(pointsAt(live)).toBe(home)
  // Somebody moved both folders to another place: it still says the old one.
  point(live, "/a/place/that/is/gone")
  prepare(home, where, "0.4.0")
  expect(pointsAt(live)).toBe(home)
})

test("while the data is being moved nothing makes a second state folder", () => {
  const root = fresh(), home = join(root, "state"), keep = keepOf(home)
  mkdirSync(join(keep, "data-1"), { recursive: true })
  symlinkSync(home, join(keep, "live"))
  expect(() => loadConfig({ DAYCHAIN_HOME: home })).toThrow("Start Daychain: it finishes that first.")
  expect(existsSync(home)).toBe(false)
  symlinkSync(join(keep, "live"), home)
  rmSync(join(keep, "live"))
  symlinkSync("data-1", join(keep, "live"))
  expect(loadConfig({ DAYCHAIN_HOME: home }).home).toBe(home)
})

test("a list of versions that names less than one before it is not believed", () => {
  const data = join(fresh(), "state.keep")
  expect(["0.4.0", "0.5.0", "0.5.0", "0.4.9", "0.10.0", "0.9.9"].map(version => olderThan(data, { version }))).toEqual([null, null, null, "0.5.0", null, "0.10.0"])
  expect(readdirSync(dirname(data))).toEqual(["state.keep"])
})
