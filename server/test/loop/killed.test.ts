// The service is killed at every step: before and after each line that it writes, at the end of each step before it
// counts, and around each question to the engine. A real process and a real kill. Each time it is started again on what it left, and the end has to
// be the same as without any kill.

import { afterAll, expect, test } from "bun:test"
import { join } from "node:path"
import { removeTempDirs, tempDir } from "../helpers"

afterAll(removeTempDirs)
const LIFE = join(import.meta.dir, "life.ts"), AT_ONCE = 4

async function live(folder: string, dieAt: number): Promise<{ killed: boolean; out: string; err: string }> {
  const child = Bun.spawn([process.execPath, LIFE, join(folder, "service.db"), join(folder, "world.db"), String(dieAt)], { stdout: "pipe", stderr: "pipe", timeout: 20_000, env: { PATH: process.env.PATH ?? "" } })
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { killed: child.signalCode === "SIGKILL", out, err }
}
const end = ({ out, err }: { out: string; err: string }): { steps: number } & Record<string, unknown> => { if (!out) throw new Error(err || "It said nothing."); return JSON.parse(out) }

test("killed at every step, it is never two goals, nothing is lost, and the end is the same", async () => {
  const { steps, ...calm } = end(await live(tempDir(), 0))
  // What the life is about: one repaired, come back, repaired again and better; one that failed twice; one put aside.
  expect(calm).toMatchObject({
    goals: [{ title: "Repair: The check unit fails: pays" }, { title: "Repair: The check unit fails: prints" }, { title: "Repair: The check unit fails: prints" }, { title: "Repair: The check unit fails: pays" }],
    told: [{ kind: "stopped" }], list: [{ state: "better", times: 2, cameBack: 1 }, { state: "ready", times: 2, itself: { may: false } }, { state: "declined", times: 1 }],
  })
  expect(steps).toBeGreaterThan(250)
  const all = Array.from({ length: steps }, (_, n) => n + 1), wrong: string[] = []
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let at = all.shift(); at !== undefined; at = all.shift()) {
      const folder = tempDir(), first = await live(folder, at)
      if (!first.killed) { wrong.push(`Step ${at} did not kill it: ${first.err}`); continue }
      const { steps: _steps, ...after } = end(await live(folder, 0))
      if (JSON.stringify(after) !== JSON.stringify(calm)) wrong.push(`After a kill at step ${at}: ${JSON.stringify(after)}`)
    }
  }))
  expect(wrong).toEqual([])
}, 180_000)

test("killed again and again, a few steps after each start, it still gets to the same end", async () => {
  const { steps: _steps, ...calm } = end(await live(tempDir(), 0)), folder = tempDir()
  let last = await live(folder, 50), kills = 0
  // Far enough apart that one step can be finished, and never at the same place.
  for (; last.killed && kills < 200; kills++) last = await live(folder, 50 + (kills % 7))
  const { steps: _again, ...after } = end(last)
  expect(kills).toBeGreaterThan(5)
  expect(after).toEqual(calm)
}, 60_000)
