import { expect, setDefaultTimeout, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createToken } from "../../../server/src/auth"
import { openStore, type Store } from "../../../server/src/store"
import { each, EVERY, pairs } from "./many"
import type { World } from "./world"

setDefaultTimeout(EVERY ? 900_000 : 90_000)
const store = <T>(world: World, does: (store: Store) => T): T => { const db = openStore(join(world.live(), "control.db")); try { return does(db) } finally { db.close() } }
const wayBackFile = (world: World) => join(world.where.admin, "way-back.json")

/** A factory that was updated, and has worked since. `then` is what was finished before the update. */
async function updated(world: World): Promise<{ then: number[] }> {
  await world.start()
  await world.until(state => state !== null)
  await world.works(10)
  const { code, data, steps } = await world.command({ do: "update", args: [world.release("2.0.0")] })
  expect({ code, result: data["result"], last: steps.at(-1) }).toEqual({ code: 0, result: "updated", last: "tidied" })
  await world.works(10)
  return { then: world.lines().flatMap(line => (/^done \d+ by 1$/.test(line) ? [Number(line.split(" ")[1])] : [])) }
}
/** The old program with the data of then, waiting for an owner, and able to work on. */
async function isBack(world: World, then: number[]): Promise<void> {
  const state = await world.until(state => state?.version === "1.0.0" && state.holds.includes("restored"))
  expect(state).toMatchObject({ holds: ["restored"], ready: true })
  await Bun.sleep(50)
  expect(world.versions()).toEqual({ program: 1, engine: 1, second: 1 })
  const { steps } = world.data("engines/acme/engine.db")
  expect([then.filter(n => !steps.has(n)), steps.size]).toEqual([[], then.length])
  expect([world.wayBack(), world.left()]).toEqual([null, []])
  rmSync(join(world.live(), "holds/restored"))
  await world.works()
  expect(world.lines().filter(line => line.startsWith("MIX"))).toEqual([])
}
async function isStillNew(world: World): Promise<void> {
  await world.until(state => state?.version === "2.0.0" && state.holds.length === 0)
  expect(world.versions()).toEqual({ program: 2, engine: 2, second: 2 })
  expect([world.wayBack(), world.left()]).toEqual([{ id: expect.any(String), from: "1.0.0", copy: true, program: true }, []])
  await world.works()
}

const BEFORE = ["journal", "stopped", "signed out"], AFTER = ["journal: after", "undo: stopped", "undo: no program", "undo: data back", "undo: old one back", "released", "service as before", "journal gone", "tidied"]

test("a new version that falls over real work: the update says so, and the way back brings the old one with its data", async () => {
  await each([null], async (_, world) => {
    world.behaviour = { "2.0.0": { fallsAtWork: 20 } }
    await world.start()
    await world.until(state => state !== null)
    await world.works(10)
    const { code, data, said } = await world.command({ do: "update", args: [world.release("2.0.0")], limits: { watchMs: 5_000 } })
    expect({ code, result: data["result"] }).toEqual({ code: 0, result: "updated" })
    expect(data["why"]).toBe("It stopped by itself when work went on. To go back to 1.0.0: sudo daychain server:update --back --factory acme")
    expect(said).toContain(String(data["why"]))
    const then = world.lines().flatMap(line => (/^done \d+ by 1$/.test(line) ? [Number(line.split(" ")[1])] : []))
    const back = await world.command({ do: "back", yes: true })
    expect({ code: back.code, data: back.data, steps: back.steps }).toEqual({ code: 0, data: { result: "back", from: "2.0.0", to: "1.0.0", why: "", shown: null }, steps: [...BEFORE, ...AFTER] })
    await isBack(world, then)
    expect(readFileSync(world.where.command, "utf8")).toContain("2.0.0")
  })
})

test("going back asks with what it costs, and only when there is a way", async () => {
  await each([null], async (_, world) => {
    await world.start()
    await world.until(state => state !== null)
    const none = await world.command({ do: "back", yes: true })
    expect([none.code, none.steps]).toEqual([1, []])
    expect(none.said).toContain("There is no way back for this factory")
    await updated(world)
    const asked = await world.command({ do: "back" })
    expect([asked.code, asked.steps]).toEqual([3, []])
    expect(asked.said).toMatch(/goes back from Daychain 2\.0\.0 to 1\.0\.0, and to its data of .+\(UTC\)\. What it did since is then not in its record any more/)
    // An older file is no way back, and says which one there is.
    expect((await world.command({ do: "update", args: [world.release("1.0.0")] })).data["why"]).toContain("sudo daychain server:update --back --factory acme")
    rmSync(join(world.where.data, `before-${world.wayBack()!.id}`), { recursive: true })
    const gone = await world.command({ do: "back", yes: true })
    expect([gone.code, gone.data["result"]]).toEqual([1, "not-started"])
    expect(gone.said).toContain("is not in")
    expect((await world.until(state => state !== null))?.version).toBe("2.0.0")
    rmSync(wayBackFile(world))
    expect((await world.command({ do: "update", args: [world.release("1.0.0", join(world.root, "again"))] })).data["why"]).not.toContain("--back")
  })
})

test("killed after every step, and what mends it killed twice more, it is all new or all old", async () => {
  const cases = pairs([...BEFORE, ...AFTER], first => (first === "journal gone" || first === "tidied" ? ["tidied"] : AFTER.includes(first) ? AFTER.slice(1) : ["released", "service as before", "journal gone", "tidied"]))
  await each(cases, async ({ first, second }, world, index) => {
    const { then } = await updated(world)
    expect((await world.command({ do: "back", yes: true, die: first })).killed).toBe(true)
    if (index % 2) { await world.reboot(); await Bun.sleep(150) }
    await world.command({ do: "settle", die: second })
    if (index % 3 === 0) await world.reboot()
    await world.command({ do: "settle", die: second })
    await world.command({ do: "settle" })
    if (AFTER.includes(first)) await isBack(world, then)
    else await isStillNew(world)
  })
})

test("the disk is full at any step", async () => {
  await each([...BEFORE, ...AFTER], async (full, world) => {
    const { then } = await updated(world), { code, said } = await world.command({ do: "back", yes: true, full })
    if (!AFTER.includes(full)) {
      expect([code, said.includes("The disk is full.")]).toEqual([1, true])
      return isStillNew(world)
    }
    if (code !== 0) { expect(code).toBe(7); await world.command({ do: "settle" }) }
    await isBack(world, then)
  })
})

test("who was signed out since the update stays out", async () => {
  await each([null], async (_, world) => {
    await world.start()
    await world.until(state => state !== null)
    const make = (label: string) => store(world, db => createToken(db, { label, role: "owner", user: "anna" }, Date.now()).info.id), phone = make("Phone"), laptop = make("Laptop")
    expect((await world.command({ do: "update", args: [world.release("2.0.0")] })).code).toBe(0)
    store(world, db => db.revokeToken(phone))
    expect((await world.command({ do: "back", yes: true })).said).toContain("Whoever was signed out, removed or given a smaller role since then has to sign in again")
    expect(store(world, db => db.tokens().filter(token => !token.revoked).map(token => token.id))).toEqual([laptop])
  })
})

test("the way back stays through an update that is no good, and goes with one that is, with a backup that is put back, and after a week", async () => {
  await each(["bad update", "good update", "restore", "a week", "a week, and it does not answer"], async (kind, world) => {
    world.behaviour = { "3.0.0": kind === "bad update" ? { breaks: true } : {} }
    await updated(world)
    const { id } = world.wayBack()!, copies = () => readdirSync(world.where.data).filter(name => name.startsWith("before-"))
    if (kind.endsWith("update")) {
      const { data } = await world.command({ do: "update", args: [world.release("3.0.0")] })
      expect(data["result"]).toBe(kind === "bad update" ? "went-back" : "updated")
      expect([world.wayBack()?.from, world.wayBack()?.id === id, world.left()]).toEqual(kind === "bad update" ? ["1.0.0", true, []] : ["2.0.0", false, []])
      expect(copies()).toEqual([`before-${world.wayBack()!.id}`])
    } else if (kind === "restore") {
      const backup = String((await world.command({ do: "backup" })).data["folder"])
      expect(world.wayBack()?.id).toBe(id)
      expect((await world.command({ do: "restore", args: [backup], yes: true })).code).toBe(0)
      expect([world.wayBack(), copies(), world.left()]).toEqual([null, [], []])
    } else {
      writeFileSync(wayBackFile(world), JSON.stringify({ ...JSON.parse(readFileSync(wayBackFile(world), "utf8")), at: Date.now() - 8 * 24 * 3_600_000 }))
      const silent = kind !== "a week"
      if (silent) await world.stop()
      await world.command({ do: "settle" })
      expect([world.wayBack()?.id ?? null, copies().length, existsSync(join(world.where.program, "versions/1.0.0"))]).toEqual(silent ? [id, 1, true] : [null, 0, false])
    }
  })
})
