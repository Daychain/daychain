// Newer versions on a computer, with programs that are really made and signed by a key of this test. What is played is the address they come from.
// Whoever pulls the plug does it at every step that src/update and linux/src name, by the number of the process itself.

import { Database } from "bun:sqlite"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { generateKeyPairSync } from "node:crypto"
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { BROKEN, Computer, NEW, OLD, programs, programsGone } from "./world"

let made = ""
const all: Computer[] = []
beforeAll(async () => { made = await programs() }, 120_000)
afterAll(async () => { for (const it of all) await it.over(); await programsGone() }, 120_000)
const computer = (env: Record<string, string> = {}): Computer => { const it = new Computer(made); it.env = env; all.push(it); return it }
/** Something that has to be there afterwards: a request that waits for the owner's yes. */
const mark = async (it: Computer, name: string): Promise<void> => { const answer = await it.call("invites.create", { person: name, role: "member" }); if (answer.got !== "ask") throw new Error(JSON.stringify(answer)) }
const marks = async (it: Computer): Promise<string[]> => { const answer = await it.call("asks.list", {}); if (answer.got !== "data") throw new Error(JSON.stringify(answer)); return answer.data.items.filter(({ operation }) => operation === "invites.create").map(({ input }) => (input as { person: string }).person).sort() }
const have = async (it: Computer): Promise<string> => { const answer = await it.call("updates.check", {}); return answer.got === "data" ? answer.data.have : JSON.stringify(answer) }
const holds = (it: Computer): string[] => { try { return readdirSync(join(it.home, "holds")) } catch { return [] } }
/** Nothing that is half may be left once the service answers again. */
const nothingHalf = (it: Computer): void => {
  expect(readdirSync(it.keep).filter(name => /partial|^before-.*\.|incoming/.test(name))).toEqual([])
  expect(existsSync(join(it.keep, "admin/update.json"))).toBe(false)
  expect(readdirSync(join(it.keep, "backups")).filter(name => name.endsWith(".partial"))).toEqual([])
  expect(readdirSync(join(it.keep, "asks"))).toEqual([])
}

test("without an address or with a list that nobody signed there is no newer version, and it says why", async () => {
  const it = computer()
  it.start()
  await it.up()
  expect(await it.call("updates.check", {})).toMatchObject({ got: "problem", problem: { code: "not-now", detail: expect.stringContaining("Nobody gave this factory an address") } })
  it.publish(NEW, undefined, generateKeyPairSync("ed25519").privateKey)
  await it.stop()
  it.start()
  await it.up()
  expect(await it.call("updates.check", {})).toMatchObject({ got: "problem", problem: { code: "outside-silent", detail: "The list of versions at that address was not signed by Daychain, so it is not used." } })
  // The list is right, and the program behind it is another one: a byte is different.
  it.publish(NEW)
  const file = join(it.root, "dist", `daychain-${NEW}`), bytes = readFileSync(file)
  bytes[1_000_000]! ^= 1
  writeFileSync(file, bytes)
  const job = await it.end((await it.yes("updates.install", { version: NEW })).id)
  expect(job).toMatchObject({ state: "failed", says: "What was fetched is not the program that the list speaks of, so it is not used. Try it again." })
  expect(await have(it)).toBe(OLD)
  expect(readdirSync(join(it.keep, "asks"))).toEqual([])
}, 90_000)

test("an update changes over in the same process, and going back brings the data of before it", async () => {
  const it = computer()
  it.publish(NEW)
  it.start()
  await it.up()
  const { pid } = it
  await mark(it, "Anna")
  const job = await it.end((await it.yes("updates.install", { version: NEW })).id)
  expect(job).toMatchObject({ state: "done", says: `The factory runs Daychain ${NEW}.`, result: { from: OLD, to: NEW } })
  expect({ have: await have(it), pid: it.pid, marks: await marks(it), holds: holds(it) }).toEqual({ have: NEW, pid, marks: ["Anna"], holds: [] })
  nothingHalf(it)
  // A copy was made before it.
  const copies = await it.call("backups.list", {})
  expect(copies).toMatchObject({ data: { items: [{ version: OLD, checked: expect.any(Number) }] } })

  // Whoever starts the old program afterwards gets the new one, and the number of the process stays.
  await it.stop()
  it.start(OLD)
  await it.up()
  expect(await have(it)).toBe(NEW)

  await mark(it, "Ben")
  const would = await it.call("updates.go_back", {}, { try: true })
  expect(would).toMatchObject({ got: "try", trial: { possible: true, would: [`The factory runs Daychain ${OLD} again, with its data from just before the update.`, expect.stringMatching(/^Everything since .* is set aside/), expect.any(String), expect.any(String)] } })
  const back = await it.end((await it.yes("updates.go_back", {})).id)
  expect(back).toMatchObject({ state: "done", result: { from: NEW, to: OLD } })
  expect({ have: await have(it), marks: await marks(it), holds: holds(it) }).toEqual({ have: OLD, marks: ["Anna"], holds: ["restored"] })
  nothingHalf(it)
}, 120_000)

test("a copy that the newer version made is not put back into the older one, and nobody calls it damaged", async () => {
  const it = computer()
  it.publish(NEW)
  it.start()
  await it.up()
  await it.end((await it.yes("updates.install", { version: NEW })).id)
  await Bun.sleep(1_000)
  const { backup } = (await it.end((await it.yes("backups.create", {})).id)).result as { backup: string }
  expect(await it.end((await it.yes("updates.go_back", {})).id)).toMatchObject({ state: "done", result: { to: OLD } })
  const why = `This copy is from Daychain ${NEW}, and this factory runs ${OLD}, which cannot read it.`
  expect(await it.call("backups.restore", { backup }, { try: true })).toMatchObject({ trial: { possible: false, problem: { detail: expect.stringContaining(why) } } })
  expect(await it.done("backups.check", { backup })).toMatchObject({ problem: { detail: expect.stringContaining(why) } })
  const list = await it.call("backups.list", {}), found = list.got === "data" ? list.data.items.find(({ id }) => id === backup) : null
  expect(found).toMatchObject({ version: NEW, checked: expect.any(Number) })
  expect(found).not.toHaveProperty("wrong")
}, 120_000)

test("an old list of versions that somebody keeps in place is refused, and one that nobody signed for long says so", async () => {
  const it = computer(), check = () => it.call("updates.check", {})
  it.publish(NEW)
  it.start()
  await it.up()
  expect(await check()).toMatchObject({ got: "data", data: { newest: NEW, notes: "Faster lists.", listed: expect.any(Number) } })
  it.publish(NEW, newest => ({ ...newest, version: OLD }))
  expect(await check()).toMatchObject({ got: "problem", problem: { detail: expect.stringContaining(`names Daychain ${OLD} as the newest, and it has named ${NEW} before`) } })
  it.publish(NEW, newest => ({ ...newest, made: Date.now() - 50 * 24 * 3_600_000 }))
  expect(await check()).toMatchObject({ got: "data", data: { newest: NEW, notes: expect.stringContaining("which is 7 weeks ago. There may be a newer version") } })
}, 60_000)

test("a version that does not start is taken back by itself", async () => {
  const it = computer()
  it.publish(BROKEN)
  it.start()
  await it.up()
  await mark(it, "Anna")
  const { pid } = it, job = await it.end((await it.yes("updates.install", { version: BROKEN })).id)
  expect(job).toMatchObject({ state: "failed", says: expect.stringContaining("it stops again and again") })
  expect({ have: await have(it), pid: it.pid, marks: await marks(it), holds: holds(it) }).toEqual({ have: OLD, pid, marks: ["Anna"], holds: [] })
  nothingHalf(it)
}, 90_000)

// ── The plug is pulled ───────────────────────────────────────────────────────

const UPDATE = ["journal", "on hold", "steps finished", "stopped", "saved", "journal: between", "new program", "started", "came up", "journal: after", "way back kept", "released", "service as before", "journal gone", "tidied"]
/** From here on the new one has shown that it works, and stays. */
const STAYS = UPDATE.indexOf("journal: after")
async function pulled(step: string, index: number): Promise<void> {
  const it = computer()
  it.publish(NEW)
  it.start()
  await it.up()
  await mark(it, "Anna")
  writeFileSync(join(it.kill, encodeURIComponent(step)), "")
  const job = await it.yes("updates.install", { version: NEW })
  expect({ step, ended: await it.ended() }).toEqual({ step, ended: "SIGKILL" })
  it.start()
  await it.up()
  const { state, says } = await it.end(job.id), stays = index >= STAYS
  expect({ step, have: await have(it), marks: await marks(it), holds: holds(it), state }).toEqual({ step, have: stays ? NEW : OLD, marks: ["Anna"], holds: [], state: stays ? "done" : "failed" })
  expect(says).toContain(stays ? NEW : "The factory is as it was")
  nothingHalf(it)
  // It can be done again.
  if (!stays && index % 4 === 0) expect(await it.end((await it.yes("updates.install", { version: NEW })).id)).toMatchObject({ state: "done" })
  await it.over()
}
for (let first = 0; first < UPDATE.length; first += 3)
  test(`killed at a step of an update: ${UPDATE.slice(first, first + 3).join(", ")}`, async () => { await Promise.all(UPDATE.slice(first, first + 3).map((step, n) => pulled(step, first + n))) }, 180_000)

test("the whole chain is killed while the new version is tried: what was watched ends by itself, and the next start puts everything right", async () => {
  const it = computer()
  it.publish(NEW)
  it.start()
  await it.up()
  writeFileSync(join(it.kill, encodeURIComponent("started")), "")
  await it.yes("updates.install", { version: NEW })
  expect(await it.ended()).toBe("SIGKILL")
  // Nobody starts it again for a moment. The service that was watched sees that nobody is there, and ends.
  for (const end = Date.now() + 20_000; Date.now() < end && await it.version(); await Bun.sleep(100));
  expect(await it.version()).toBe(null)
  it.start()
  await it.up()
  expect(await have(it)).toBe(OLD)
}, 90_000)

test("an older version that meets a newer record refuses in words and does not touch it", async () => {
  const it = computer()
  it.start()
  await it.up()
  await mark(it, "Anna")
  await it.stop()
  for (const [file, raise] of [
    ["control.db", "INSERT INTO migration VALUES(999, 1)"],
    ["service.db", "PRAGMA user_version = 999"], ["service.db", "UPDATE talk_form SET number = 999"], ["service.db", "INSERT INTO loop_form VALUES(999)"], ["api.db", "PRAGMA user_version = 999"],
  ] as const) {
    const path = join(it.home, file), before = readFileSync(path), db = new Database(path)
    db.run(raise)
    db.close()
    const raised = new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex")
    it.start()
    expect({ file, raise, ended: await it.ended(), said: it.said().slice(-900) }).toMatchObject({ file, raise, ended: 78 })
    expect(it.said().trim().split("\n").at(-1)).toContain("This factory was last used by a newer Daychain than this one")
    expect(new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex")).toBe(raised)
    // Nothing waits to be written into it either.
    if (existsSync(`${path}-wal`)) expect(readFileSync(`${path}-wal`).length).toBe(0)
    rmSync(`${path}-shm`, { force: true })
    writeFileSync(path, before)
  }
  it.start()
  await it.up()
  expect(await marks(it)).toEqual(["Anna"])
}, 90_000)
