import { expect, test } from "bun:test"
import { appendFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { BrokenOff } from "../../src/run/goal"
import { honestUser, world, type World } from "./support"

/** A user who cannot get to one behaviour the first `times` times. What each run was asked is kept. */
async function retried(times: number): Promise<{ w: World; asked: string[][] }> {
  const asked: string[][] = []
  let user = null as ReturnType<typeof honestUser> | null
  const w = await world({ options: { userTest: async order => {
    asked.push(order.assertions.map(({ id }) => id))
    const run = { ...(await user!(order)), startedAt: Date.now() + 3_600_000 }, last = run.verdicts.at(-1)!
    if (asked.length <= times) { last.result = "unproven"; last.observed = "There was no way to do this." }
    return run
  } } })
  user = honestUser(join(w.bench.dir, "computers"))
  return { w, asked }
}

test("only what was not proven yet is tried again, and the last run holds everything with its proof", async () => {
  const { w, asked } = await retried(2)
  try {
    const goal = await w.goal()
    expect(await w.ended(goal)).toBe("done")
    const all = asked[0]!, left = all.at(-1)!
    expect(all.length).toBeGreaterThan(1)
    expect(asked).toEqual([all, [left], [left]])
    const runs = w.engine.read.validations(goal), last = runs.at(-1)!
    expect(last.verdicts.map(({ assertion, result }) => [assertion, result])).toEqual(all.map(id => [id, "pass"]))
    // The names stay short, also after two rounds, and fit in an address.
    expect(last.evidence.map(({ id }) => id).toSorted()).toEqual([`e-${left}`, ...all.slice(0, -1).map(id => `${runs[0]!.id}.e-${id}`)].toSorted())
    expect(readdirSync(join(w.engine.evidence, last.id)).toSorted()).toEqual(all.map(id => `${id}.txt`).toSorted())
  } finally { await w.close() }
}, 30_000)

test("what was proven is tried again when its proof is no longer what was written down", async () => {
  const { w, asked } = await retried(1)
  try {
    const goal = await w.goal()
    await w.until("the first run is on record", () => w.engine.read.validations(goal).length === 1)
    const first = w.engine.read.validations(goal)[0]!, one = first.evidence[0]!
    appendFileSync(join(w.engine.evidence, first.id, one.file), " and more")
    expect(await w.ended(goal)).toBe("done")
    expect(asked[1]).toEqual([one.assertion!, asked[0]!.at(-1)!])
  } finally { await w.close() }
}, 30_000)

test("a model that falls away halfway loses nothing of what was proven before", async () => {
  const asked: string[][] = []
  let user = null as ReturnType<typeof honestUser> | null
  const w = await world({ options: { userTest: async order => {
    asked.push(order.assertions.map(({ id }) => id))
    const run = { ...(await user!(order)), startedAt: Date.now() + 3_600_000 }
    if (asked.length > 2) return run
    // It gets through one more each time, and then its provider is overloaded.
    const seen = run.verdicts[0]!.assertion, verdicts = run.verdicts.map(verdict => (verdict.assertion === seen ? verdict : { ...verdict, result: "unproven" as const, observed: "This was not checked.", evidence: [] }))
    throw new BrokenOff("The model cannot answer right now.", { ...run, verdicts, evidence: run.evidence.filter(item => item.assertion === seen) })
  } } })
  user = honestUser(join(w.bench.dir, "computers"))
  try {
    const goal = await w.goal()
    expect(await w.ended(goal)).toBe("done")
    const all = asked[0]!
    expect(all.length).toBeGreaterThan(2)
    expect(asked).toEqual([all, all.slice(1), all.slice(2)])
    expect(w.engine.read.validations(goal).map(run => run.verdicts.filter(({ result }) => result === "pass").length)).toEqual([1, 2, all.length])
  } finally { await w.close() }
}, 30_000)
