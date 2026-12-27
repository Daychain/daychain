// Copies of the factory on a computer: made beside the service that goes on, opened afterwards, kept in a number, and put back here and on another
// computer. With programs that are really made, so that every process is the one that people have.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { lockedIn, unlock, WORD_FILE } from "../../../linux/src/backup/word"
import { openVault, privateFile } from "../../../vault/src/index"
import { newKeyBytes, open as unsealed } from "../../../vault/src/sealed"
import { person, secret } from "../../../vault/test/stage"
import { Computer, OLD, programs, programsGone } from "./world"

let made = ""
const all: Computer[] = []
beforeAll(async () => { made = await programs() }, 120_000)
afterAll(async () => { for (const it of all) await it.over(); await programsGone() }, 120_000)
const computer = (env: Record<string, string> = {}): Computer => { const it = new Computer(made); it.env = env; all.push(it); return it }
const mark = async (it: Computer, name: string): Promise<void> => { const answer = await it.call("invites.create", { person: name, role: "member" }); if (answer.got !== "ask") throw new Error(JSON.stringify(answer)) }
const marks = async (it: Computer): Promise<string[]> => { const answer = await it.call("asks.list", {}); if (answer.got !== "data") throw new Error(JSON.stringify(answer)); return answer.data.items.filter(({ operation }) => operation === "invites.create").map(({ input }) => (input as { person: string }).person).sort() }
const copies = async (it: Computer) => { const answer = await it.call("backups.list", {}); if (answer.got !== "data") throw new Error(JSON.stringify(answer)); return answer.data.items }
const copy = async (it: Computer): Promise<{ id: string; where: string; keys: string; says: string }> => {
  const job = await it.end((await it.yes("backups.create", {})).id)
  if (job.state !== "done") throw new Error(job.says)
  const { backup, folder, keys } = job.result as { backup: string; folder: string; keys: string }
  return { id: backup, where: folder, keys, says: job.says }
}
const kill = (it: Computer, step: string): void => writeFileSync(join(it.kill, encodeURIComponent(step)), "")
const holds = (it: Computer): string[] => { try { return readdirSync(join(it.home, "holds")) } catch { return [] } }
/** What lies in the folder of a computer, without the names that change. */
const halves = (it: Computer): string[] => ["", "backups", "asks", "admin"].flatMap(at => { try { return readdirSync(join(it.keep, at)).map(name => join(at, name)) } catch { return [] } }).filter(name => /partial|^asks\/|update\.json/.test(name))

test("a copy is made while the service goes on, is opened, and none goes because of a few new ones", async () => {
  const it = computer()
  it.settings({ copiesKept: 1 })
  it.start()
  await it.up()
  await mark(it, "Anna")
  expect(existsSync(it.keep)).toBe(false)
  const first = await copy(it)
  expect(first.says).toStartWith("The copy is made and was opened: it is whole.")
  expect(await copies(it)).toMatchObject([{ id: first.id, version: OLD, checked: expect.any(Number) }])
  for (let n = 0; n < 2; n++) { await Bun.sleep(1_000); await copy(it) }
  const now = await copies(it)
  // By days and not by number: everything of the last three days stays. Which ones go later is in linux/test/exchange/copies.test.ts.
  expect(now).toHaveLength(3)
  expect(now.map(({ id }) => id)).toContain(first.id)
  // What opens the vault is in none of them, and neither is a sign-in of this computer.
  for (const { where } of now) expect(readdirSync(where, { recursive: true }).filter(name => /vault\.key|desktop\.token/.test(String(name)))).toEqual([])
  expect(halves(it)).toEqual([])
}, 90_000)

test("a new factory makes its first copy by itself, and says it when there is no place for one", async () => {
  const it = computer({ FIRST_MS: "0" }), disk = join(it.root, "disk")
  mkdirSync(disk)
  it.settings({ copiesIn: disk })
  it.start()
  await it.up()
  for (const end = Date.now() + 20_000; Date.now() < end && !(await copies(it)).some(({ checked }) => checked); await Bun.sleep(200));
  const [first] = await copies(it)
  expect(first).toMatchObject({ checked: expect.any(Number), where: expect.stringContaining(`${disk}/Daychain-`) })
  await it.stop()
  // The disk is taken out. Nothing is written where it was.
  rmSync(disk, { recursive: true })
  it.start()
  await it.up()
  for (const end = Date.now() + 20_000; Date.now() < end; await Bun.sleep(200)) { const list = await it.call("trouble.list", {}); if (list.got === "data" && list.data.items.length) break }
  expect(await it.call("trouble.list", {})).toMatchObject({ data: { items: [{ id: "copies", what: expect.stringContaining(`The folder for the copies is not there: ${disk}`) }] } })
  expect(existsSync(disk)).toBe(false)
}, 90_000)

test("killed at every step of a copy nothing half counts as one, and the next one is whole", async () => {
  const it = computer()
  it.start()
  await it.up()
  await mark(it, "Anna")
  let whole = 0
  for (const step of ["folder", "file control.db", "files", "compared", "list", "named"]) {
    kill(it, step)
    const job = await it.end((await it.yes("backups.create", {})).id)
    expect({ step, state: job.state, says: job.says }).toMatchObject({ step, state: "failed", says: expect.stringContaining("was ended in the middle") })
    // Once it has its name it is whole. Nobody has opened it yet, and the list says so.
    if (step === "named") whole++
    expect((await copies(it)).map(({ checked }) => checked)).toEqual(Array(whole).fill(null))
    await Bun.sleep(1_000)
  }
  await copy(it)
  expect((await copies(it)).map(({ checked }) => checked !== null)).toEqual([true, false])
  expect(halves(it)).toEqual([])
  expect(await marks(it)).toEqual(["Anna"])
}, 120_000)

test("the service is killed while a copy is made: the process beside it ends by itself, and nothing half stays", async () => {
  const it = computer()
  it.start()
  await it.up()
  await it.yes("backups.create", {})
  process.kill(it.pid!, "SIGKILL")
  expect(await it.ended()).toBe("SIGKILL")
  it.start()
  await it.up()
  const { id } = await copy(it)
  expect((await copies(it))[0]!.id).toBe(id)
  expect(halves(it)).toEqual([])
}, 60_000)

test("a copy with one byte changed is found, is not put back, and is not the one that stays", async () => {
  const it = computer()
  it.settings({ copiesKept: 1 })
  it.start()
  await it.up()
  await mark(it, "Anna")
  const { id, where } = await copy(it), file = join(where, "files/control.db"), bytes = readFileSync(file)
  bytes[20_000]! ^= 1
  writeFileSync(file, bytes)
  const restored = await it.end((await it.yes("backups.restore", { backup: id })).id)
  expect(restored).toMatchObject({ state: "failed", says: expect.stringContaining("control.db") })
  expect(await copies(it)).toMatchObject([{ id, checked: null, wrong: expect.stringContaining("control.db") }])
  expect(await it.call("backups.restore", { backup: id }, { try: true })).toMatchObject({ trial: { possible: false, problem: { detail: expect.stringContaining("damaged") } } })
  expect({ marks: await marks(it), holds: holds(it), health: (await it.version()) !== null }).toEqual({ marks: ["Anna"], holds: [], health: true })
  // A list that was changed is no copy at all.
  await Bun.sleep(1_000)
  const second = await copy(it)
  // It was whole once, so it stays until there are enough good ones that are newer. Here one is enough.
  expect((await copies(it)).map(({ id }) => id)).toEqual([second.id])
  writeFileSync(join(second.where, "manifest.json"), readFileSync(join(second.where, "manifest.json"), "utf8").slice(0, -5))
  expect(await copies(it)).toEqual([])
}, 90_000)

test("two factories on one disk: each makes its own copy, and an owner reads that the other one is another factory", async () => {
  const it = computer({ FIRST_MS: "0" }), disk = join(it.root, "disk"), other = computer({ FIRST_MS: "0" }), own = async (of: Computer) => (await copies(of)).filter(copy => !copy.of && copy.checked)
  mkdirSync(disk)
  for (const [one, name] of [[it, "Garden shop"], [other, "Workshop"]] as const) { one.settings({ copiesIn: disk, name }); one.start(); await one.up(); for (const end = Date.now() + 30_000; Date.now() < end && !(await own(one)).length; await Bun.sleep(200)); }
  // The second one saw the good copy of the first, and made one of itself all the same.
  expect([(await own(it)).length, (await own(other)).length]).toEqual([1, 1])
  expect(readdirSync(disk).filter(name => name.startsWith("Daychain-"))).toHaveLength(2)
  const theirs = (await copies(other)).find(({ of }) => of)!
  expect(theirs.of).toBe("Garden shop")
  // The mark of a copy is there a moment before the work on it is over, and nothing is put back meanwhile.
  let trial = await other.call("backups.restore", { backup: theirs.id }, { try: true })
  for (const end = Date.now() + 30_000; Date.now() < end && JSON.stringify(trial).includes("is being made. Wait"); trial = await other.call("backups.restore", { backup: theirs.id }, { try: true })) await Bun.sleep(200)
  expect(trial).toMatchObject({ trial: { possible: true, would: expect.arrayContaining([expect.stringMatching(/^This is a copy of "Garden shop" and not of this factory\./), expect.stringMatching(/^Nobody can tell who wrote the list/)]) } })
}, 120_000)

test("putting a copy back keeps the present state aside, and says before it what is lost", async () => {
  const it = computer()
  it.start()
  await it.up()
  await mark(it, "Anna")
  const { id } = await copy(it), { pid } = it
  await mark(it, "Ben")
  const trial = await it.call("backups.restore", { backup: id }, { try: true })
  expect(trial).toMatchObject({ trial: { possible: true } })
  expect(trial.got === "try" ? trial.trial.would.join(" ") : "").toMatch(/goes back to how it was on .* is set aside.* stays on this computer and is not deleted/)
  const job = await it.end((await it.yes("backups.restore", { backup: id })).id)
  expect(job).toMatchObject({ state: "done", result: { backup: id, keptBefore: "data-1", keysLost: false } })
  expect({ marks: await marks(it), holds: holds(it), pid: it.pid }).toEqual({ marks: ["Anna"], holds: ["restored"], pid })
  expect(existsSync(join(it.keep, "data-1/control.db"))).toBe(true)
  expect(halves(it)).toEqual([])
  // From here on the state folder is a link, and a copy, a start and one more restore do not mind.
  await it.stop()
  it.start()
  await it.up()
  await Bun.sleep(1_000)
  const next = await copy(it)
  expect(await it.end((await it.yes("backups.restore", { backup: next.id })).id)).toMatchObject({ state: "done" })
  expect(await marks(it)).toEqual(["Anna"])
}, 120_000)

for (const [how, spoil] of [
  ["the state folder is gone", () => {}],
  ["somebody made an empty one since", (it: Computer) => mkdirSync(it.home)],
  ["the link inside leads to the new place already", (it: Computer) => { rmSync(join(it.keep, "live")); symlinkSync("data-1", join(it.keep, "live")) }],
] as const) test(`the plug is pulled while the state folder moves in: ${how}`, async () => {
  const it = computer()
  it.start()
  await it.up()
  await mark(it, "Anna")
  const { id } = await copy(it)
  await it.stop()
  // As it lies between two steps of moveIn() in linux/src/backup/home.ts.
  renameSync(it.home, join(it.keep, "data-1"))
  spoil(it)
  it.start()
  await it.up()
  expect({ marks: await marks(it), copies: (await copies(it)).map(copy => copy.id), link: lstatSync(it.home).isSymbolicLink() }).toEqual({ marks: ["Anna"], copies: [id], link: true })
}, 60_000)

const RESTORE = ["journal", "stopped", "signed out", "switched", "started", "came up", "journal: after", "released", "service as before", "journal gone", "tidied"], STAYS = RESTORE.indexOf("journal: after")
async function pulled(step: string, index: number): Promise<void> {
  const it = computer()
  it.start()
  await it.up()
  await mark(it, "Anna")
  const { id } = await copy(it)
  await mark(it, "Ben")
  kill(it, step)
  const job = await it.yes("backups.restore", { backup: id })
  expect({ step, ended: await it.ended() }).toEqual({ step, ended: "SIGKILL" })
  it.start()
  await it.up()
  const { state } = await it.end(job.id), stays = index >= STAYS
  expect({ step, marks: await marks(it), holds: holds(it), state }).toEqual({ step, marks: stays ? ["Anna"] : ["Anna", "Ben"], holds: stays ? ["restored"] : [], state: stays ? "done" : "failed" })
  expect(halves(it)).toEqual([])
  expect((await copies(it)).map(copy => copy.id)).toEqual([id])
  await it.over()
}
for (let first = 0; first < RESTORE.length; first += 3)
  test(`killed at a step of a restore: ${RESTORE.slice(first, first + 3).join(", ")}`, async () => { await Promise.all(RESTORE.slice(first, first + 3).map((step, n) => pulled(step, first + n))) }, 180_000)

/** As a server gives it: a folder with `vault.key` that the service can only read. */
const credential = (folder: string): string => { mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, "vault.key"), newKeyBytes()); return folder }

for (const there of ["a key beside the vault", "a key that systemd gives"] as const) test(`another computer with ${there} finds the copy on the disk, puts it back, and opens the keys only with the recovery word`, async () => {
  const it = computer(), disk = join(it.root, "disk"), vault = join(it.home, "vault")
  mkdirSync(disk)
  mkdirSync(vault, { recursive: true, mode: 0o700 })
  const open = await openVault({ folder: vault, key: privateFile(vault), given: null, inside: [], now: Date.now })
  await open.add(secret({ name: "SHOP_KEY" }), "a-made-up-value-for-this-test", person)
  await open.close()
  it.settings({ copiesIn: disk })
  it.start()
  await it.up()
  await mark(it, "Anna")
  expect((await copy(it))).toMatchObject({ keys: "only-here", says: expect.stringContaining("open only on this computer") })
  const word = (await it.done("backups.set_word", {})).word as string
  expect(word).toMatch(/^([a-z2-9]{4}-){5}[a-z2-9]{4}$/)
  await Bun.sleep(1_000)
  const { id, keys, where } = await copy(it)
  expect(keys).toBe("with-word")
  // The word is in no file of the factory, and neither the key nor the value is in the copy.
  const key = readFileSync(join(vault, "vault.key")), files = readdirSync(where, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))
  const holding = (what: string | Buffer): string[] => files.filter(file => readFileSync(file).includes(what)).map(file => file.slice(where.length))
  expect({ key: holding(key), written: holding(key.toString("base64")), word: holding(word), value: holding("a-made-up-value-for-this-test") }).toEqual({ key: [], written: [], word: [], value: [] })
  await it.stop()

  const given = there === "a key that systemd gives" ? join(it.root, "credentials") : null
  const other = computer(given ? { CREDENTIALS_DIRECTORY: credential(given) } : {})
  other.settings({ copiesIn: disk })
  other.start()
  await other.up()
  // It is another factory until the copy is put back, so there the copy has a longer name.
  const theirs = (await copies(other)).find(copy => copy.where === where)!
  expect(theirs.id).toStartWith(`${id}.`)
  const job = await other.end((await other.yes("backups.restore", { backup: theirs.id })).id)
  expect(job).toMatchObject({ state: "done", result: { backup: id, keysLost: true } })
  expect(await marks(other)).toEqual(["Anna"])
  expect(await other.done("backups.open_keys", { word: "aaaa-aaaa-aaaa-aaaa-aaaa-aaaa" })).toMatchObject({ problem: { code: "wrong" } })
  expect(await other.done("backups.open_keys", { word: word.toUpperCase().replaceAll("-", " ") })).toEqual({ open: true })
  const theirKey = given ? readFileSync(join(given, "vault.key")) : key, sealed = readFileSync(join(other.home, "vault/vault.sealed"))
  // With a key of its own the server locks what was in the vault with that one, and the same word opens the copies that it makes from now on.
  expect(unsealed(sealed, theirKey)?.secrets.map(entry => entry.name)).toEqual(["SHOP_KEY"])
  if (!given) expect(readFileSync(join(other.home, "vault/vault.key")).equals(key)).toBe(true)
  else expect([existsSync(join(other.home, "vault/vault.key")), unlock(lockedIn(join(other.home, "vault", WORD_FILE))!, word)]).toEqual([false, new Uint8Array(theirKey)])
  expect(await other.done("backups.open_keys", { word })).toMatchObject({ problem: { code: "settled" } })
}, 120_000)
