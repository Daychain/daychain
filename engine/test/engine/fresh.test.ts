import { expect, test } from "bun:test"
import { existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Computer } from "../../src/contract"
import { freshComputers } from "../../src/run/fresh"
import { honestUser, world } from "./support"

/** Computers that take `minutes` each to make, and what happened to them. */
function maker(minutes = 1) {
  const log: string[] = [], it = { log, now: 0, made: 0, broken: null as Error | null, dead: new Set<string>(), wait: null as Promise<void> | null, open: async () => {
    if (it.broken) throw it.broken
    await it.wait
    const id = `pc-${++it.made}`
    let up = false
    it.now += minutes * 60_000
    log.push(`make ${id}`)
    return { folder: "", close: async () => { log.push(`end ${id}`) }, computer: { id, driver: "none", recipe: {}, state: () => (up ? "ready" : "stopped"), start: async () => { up = true; log.push(`start ${id}`) }, exec: async () => ({ exitCode: it.dead.has(id) ? null : 0, stdout: id }) } as unknown as Computer }
  } }
  return it
}
/** As the user tester does it: whatever is not ready is started first. */
const use = async (computer: Computer): Promise<string> => { if (computer.state() !== "ready") await computer.start(); return (await computer.exec(["who"])).stdout }

test("every behaviour gets a new computer, and there is never more than one", async () => {
  const it = maker(), fresh = await freshComputers(it.open, () => it.now)
  for (const expected of ["pc-1", "pc-2", "pc-3"]) { expect([await use(fresh.computer), await use(fresh.computer), fresh.computer.id]).toEqual([expected, expected, expected]); fresh.tried() }
  await fresh.close()
  expect(it.log).toEqual(["make pc-1", "start pc-1", "end pc-1", "make pc-2", "start pc-2", "end pc-2", "make pc-3", "start pc-3", "end pc-3"])
})

test("a product that takes long to make is shared once ten minutes are used up", async () => {
  const it = maker(4), fresh = await freshComputers(it.open, () => it.now), got: string[] = []
  for (let i = 0; i < 5; i++) { got.push(await use(fresh.computer)); fresh.tried() }
  expect(got).toEqual(["pc-1", "pc-2", "pc-3", "pc-3", "pc-3"])
  const slow = maker(11), one = await freshComputers(slow.open, () => slow.now)
  await use(one.computer); one.tried()
  expect(await use(one.computer)).toBe("pc-1")
})

test("one that is gone is replaced, also when the time for new ones is used up", async () => {
  const it = maker(11), fresh = await freshComputers(it.open, () => it.now)
  await use(fresh.computer); fresh.tried()
  it.dead.add("pc-1")
  await fresh.computer.start()
  expect(await use(fresh.computer)).toBe("pc-2")
})

test("when no new one can be made that is kept, and one that comes too late is removed", async () => {
  const it = maker(), fresh = await freshComputers(it.open, () => it.now)
  await use(fresh.computer); fresh.tried()
  it.broken = new Error("Docker is gone.")
  for (let i = 0; i < 2; i++) await expect(use(fresh.computer)).rejects.toThrow("Docker is gone.")
  expect(fresh.fault()?.message).toBe("Docker is gone.")

  const late = maker(), left = await freshComputers(late.open, () => late.now), gate = Promise.withResolvers<void>()
  left.tried()
  late.wait = gate.promise
  const pending = use(left.computer)
  await Bun.sleep(1)
  await left.close()
  gate.resolve()
  await expect(pending).rejects.toThrow("The trial is over.")
  expect(late.log).toEqual(["make pc-1", "end pc-1", "end pc-1", "make pc-2", "end pc-2"])
})

test("in a whole goal, nothing that one behaviour leaves behind reaches the next", async () => {
  const seen: [string, boolean][] = []
  let user = null as ReturnType<typeof honestUser> | null
  const w = await world({ options: { userTest: async order => {
    for (const _ of order.assertions) {
      if (order.computer.state() !== "ready") await order.computer.start()
      const mark = join(order.computer.recipe.workdir, "left-behind")
      seen.push([order.computer.id, existsSync(mark)])
      writeFileSync(mark, "")
      order.tried({ assertion: "VAL-GREET-001", result: "pass", observed: "", evidence: [] }, true)
    }
    if (order.computer.state() !== "ready") await order.computer.start()
    return user!(order)
  } } })
  user = honestUser(join(w.bench.dir, "computers"))
  try {
    expect(await w.ended(await w.goal())).toBe("done")
    expect([new Set(seen.map(([id]) => id)).size, seen.some(([, left]) => left), w.driver.left()]).toEqual([4, false, []])
  } finally { await w.close() }
}, 30_000)
