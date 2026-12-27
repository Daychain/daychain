// What the service of a server asks for, done by the administrator's command: server:asked.

import { expect, setDefaultTimeout, test } from "bun:test"
import { copyFileSync, existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type Ask, asksIn, dropAsk, known, programFile, type Said, said, writeAsk } from "../../src/asked/ask"
import { NEW } from "../../src/asked/side"
import { nameOf } from "../../src/backup/home"
import { versionNow } from "../../src/update/programs"
import { each } from "./many"
import { World } from "./world"

setDefaultTimeout(120_000)
let number = 0
const DAY = 24 * 3_600_000
async function busy(world: World): Promise<void> { await world.start(); await world.until(state => state !== null); await world.works(10) }
/** As the service would write it. */
function ask(world: World, more: Pick<Ask, "word"> & Partial<Ask>): Ask {
  const { data } = world.where, made = writeAsk(data, { v: 1, id: `ask-${++number}`, at: Date.now() + number, was: { version: versionNow(world.where), data: nameOf(data) }, ...more })
  writeFileSync(join(asksIn(data), NEW), "")
  return made
}
const end = (world: World, { id }: Ask): Said | null => said(world.where.data, id)
const asked = async (world: World, more: object = {}) => await world.command({ do: "asked", ...more })

test("a copy is made and opened, the list is told, and the app cannot delete the last ones", async () => {
  await each([null], async (_, world) => {
    await busy(world)
    const made = ask(world, { word: "backup", keep: 1 })
    expect((await asked(world)).code).toBe(0)
    const first = end(world, made)!
    expect(first).toMatchObject({ error: null, result: { opened: true, version: "1.0.0", removed: [] } })
    expect(existsSync(join(asksIn(world.where.data), NEW))).toBe(false)
    const { backup } = first.result as { backup: string }
    expect(known(world.where.data)).toMatchObject({ backups: world.where.backups, copies: [{ id: backup, version: "1.0.0", opened: expect.any(Number) }], wayBack: null })
    // Older ones, as if they had been made on other days. However few are asked for, those of three days stay, and none that is young goes.
    const older = (days: number): string => { const id = new Date(Date.now() - days * DAY).toISOString().slice(0, 19).replace("T", "-").replaceAll(":", ""), from = join(world.where.backups, backup), to = join(world.where.backups, id); Bun.spawnSync(["cp", "-R", from, to]); const list = join(to, "manifest.json"); writeFileSync(list, JSON.stringify({ ...JSON.parse(readFileSync(list, "utf8")), made: Date.now() - days * DAY })); return id }
    const [yesterday, week, month] = [older(1), older(7), older(30)]
    // Its list was written by this test, so it is not closed. It counts all the same.
    await Bun.sleep(1_000)
    const second = ask(world, { word: "backup", keep: 1 })
    await asked(world)
    expect(end(world, second)).toMatchObject({ error: null, result: { removed: [month] } })
    expect(readdirSync(world.where.backups)).toContain(week!)
    const remove = ask(world, { word: "remove", backup: yesterday! })
    await asked(world)
    expect(end(world, remove)!.error).toContain("keeps at least 3 good copies")
    expect(readdirSync(world.where.backups)).toContain(yesterday!)
    // With more of them an old one goes, and one of the last days still does not.
    const [old] = [older(9), older(10)], gone = ask(world, { word: "remove", backup: old! }), young = ask(world, { word: "remove", backup: yesterday! })
    await asked(world)
    expect(end(world, gone)).toMatchObject({ error: null })
    expect(end(world, young)!.error).toContain("every one of the last 3 days")
    expect(readdirSync(world.where.backups)).not.toContain(old!)
    // A name that leads out of the folder is no name of a copy.
    const out = ask(world, { word: "remove", backup: "../acme" })
    await asked(world)
    expect(end(world, out)!.error).toBe("Nobody said which copy.")
  })
})

test("whoever has taken over the factory can have no copy called damaged, delete none of the last ones, and fill the disk with none", async () => {
  await each([null], async (_, world) => {
    await busy(world)
    const { backups, data } = world.where, ids: string[] = []
    ask(world, { word: "backup" })
    await asked(world)
    const [first] = readdirSync(backups), at = (days: number): string => { const made = Date.now() - days * DAY, id = new Date(made).toISOString().slice(0, 19).replace("T", "-").replaceAll(":", ""), to = join(backups, id); Bun.spawnSync(["cp", "-R", join(backups, first!), to]); const list = join(to, "manifest.json"); writeFileSync(list, JSON.stringify({ ...JSON.parse(readFileSync(list, "utf8")), made })); ids.push(id); return id }
    for (const days of [4, 5, 6]) at(days)
    // Opening is the factory's own work, and here it fails each time.
    world.behaviour = {}
    writeFileSync(join(data, "try.partial"), "")
    Bun.spawnSync(["chmod", "500", data])
    try {
      const opened = ids.map(backup => ask(world, { word: "open", backup }))
      await asked(world)
      for (const one of opened) expect(end(world, one)!.error).toBeString()
    } finally { Bun.spawnSync(["chmod", "700", data]) }
    expect(known(data)!.copies.map(({ wrong }) => wrong)).toEqual([null, null, null, null])
    // Even with such a mark they go by their age and their number alone.
    for (const id of ids) writeFileSync(join(backups, id, "opened.json"), JSON.stringify({ opened: null, wrong: "It does not open." }))
    const gone = ids.map(backup => ask(world, { word: "remove", backup }))
    await asked(world)
    expect(gone.map(one => end(world, one)!.error?.slice(0, 33) ?? null)).toEqual(["This server keeps at least 3 good", "This server keeps at least 3 good", null])
    expect(readdirSync(backups)).toHaveLength(3)
    // One that was really changed on the disk is found by the administrator's own comparison.
    writeFileSync(join(backups, ids[0]!, "files/config.json"), "{}")
    const wrong = ask(world, { word: "open", backup: ids[0]! })
    await asked(world)
    expect(end(world, wrong)!.error).toContain("config.json in this backup is missing or was changed")
    expect(known(data)!.copies.find(({ id }) => id === ids[0])!.wrong).toContain("config.json")
    // More than a dozen in a day are never needed.
    for (let n = 0; n < 12; n++) at(n / 100 + 0.01)
    const more = ask(world, { word: "backup" })
    await asked(world)
    expect(end(world, more)!.error).toContain("within a day")
  })
})

test("an update is asked for with its program beside it, and going back and putting back as well", async () => {
  await each([null], async (_, world) => {
    await busy(world)
    const copy = ask(world, { word: "backup" })
    await asked(world)
    const update = ask(world, { word: "update", version: "2.0.0" })
    copyFileSync(world.release("2.0.0"), programFile(world.where.data, update.id))
    expect((await asked(world)).code).toBe(0)
    expect(end(world, update)).toMatchObject({ says: "The factory runs Daychain 2.0.0.", error: null, result: { from: "1.0.0", to: "2.0.0" } })
    expect(world.versions()).toEqual({ program: 2, engine: 2, second: 2 })
    expect(known(world.where.data)!.wayBack).toMatchObject({ version: "1.0.0" })
    expect(readdirSync(world.where.admin).filter(name => name.startsWith("asked"))).toEqual([])
    const back = ask(world, { word: "back" })
    await asked(world)
    expect(end(world, back)).toMatchObject({ error: null, result: { from: "2.0.0", to: "1.0.0" } })
    expect(world.versions()).toEqual({ program: 1, engine: 1, second: 1 })
    const restore = ask(world, { word: "restore", backup: (end(world, copy)!.result as { backup: string }).backup })
    await asked(world)
    expect(end(world, restore)).toMatchObject({ error: null, result: { data: "data-2", keptBefore: "data-1" } })
  })
})

test("a program that nobody signed, a link in its place and words of its own bring the service nothing", async () => {
  await each([null], async (_, world) => {
    await busy(world)
    const { data } = world.where, unsigned = ask(world, { word: "update", version: "2.0.0" })
    writeFileSync(programFile(data, unsigned.id), "#!/bin/sh\nexit 0\n")
    await asked(world)
    expect(end(world, unsigned)!.error).toContain("not a signed release")
    const link = ask(world, { word: "update", version: "2.0.0" })
    symlinkSync("/nonexistent/secret", programFile(data, link.id))
    await asked(world)
    expect(end(world, link)!.error).toContain("is not there any more")
    // A word that is not one of the six is no request at all.
    writeFileSync(join(asksIn(data), "other.json"), JSON.stringify({ v: 1, id: "other", word: "sh", at: 1 }))
    expect((await asked(world)).code).toBe(0)
    expect(existsSync(join(asksIn(data), "other.said"))).toBe(false)
    expect(world.versions().program).toBe(1)
    await world.works()
  })
})

test("killed in the middle it is not done a second time: what was begun is settled, and told", async () => {
  const steps = ["journal", "saved", "started", "journal: after", "journal gone", "tidied"], stays = ["journal: after", "journal gone", "tidied"]
  await each(steps, async (step, world) => {
    await busy(world)
    const update = ask(world, { word: "update", version: "2.0.0" })
    copyFileSync(world.release("2.0.0"), programFile(world.where.data, update.id))
    expect((await asked(world, { die: step })).killed).toBe(true)
    expect(end(world, update)?.ended ?? null).toBe(null)
    expect((await asked(world)).code).toBe(0)
    const done = stays.includes(step!)
    expect({ step, ...end(world, update) }).toMatchObject({ step, ended: expect.any(Number), error: done ? null : expect.stringContaining("The factory is as it was"), result: done ? { from: "1.0.0", to: "2.0.0" } : null })
    const version = done ? 2 : 1
    await world.until(state => state?.version === `${version}.0.0` && state.holds.length === 0)
    expect(world.versions()).toEqual({ program: version, engine: version, second: version })
    dropAsk(world.where.data, update.id)
    expect(readdirSync(asksIn(world.where.data)).filter(name => name !== "known")).toEqual([])
  })
})
