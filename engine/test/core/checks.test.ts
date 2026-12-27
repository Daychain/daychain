// A check that somebody wants to see run by itself is written down before anything starts.

import { expect, test } from "bun:test"
import type { ActionResult, EngineAction, Principal } from "../../src/contract"
import { programFor } from "../../src/core"
import { PERSON, world, type World } from "./helpers"

const DESK = programFor("desk", "ana"), run = (w: World, name: string, task: string | null = null, actor: Principal = DESK, once: string | null = null): Promise<ActionResult> => w.kernel.run({ kind: "check.run", name, task } as EngineAction, actor, { once })
const no = (result: ActionResult, about: string | RegExp): void => { expect(result.ok).toBe(false); expect(result.note).toMatch(about) }

test("a program has a check run, once for each time it asks", async () => {
  const w = world(), { tasks: [task] } = await w.running()
  no(await run(w, "tset"), "no check called tset. There are: test, all")
  no(await run(w, "constructor"), "no check")
  no(await run(w, "test", "T9"), "no task T9")
  no(await run(w, "test", task!), "no change yet")
  w.step(task!)
  const asked = await run(w, "test", task!, DESK, "k1")
  expect(asked).toMatchObject({ ok: true, id: "C1", note: expect.stringContaining(`the change of ${task}`) })
  expect(await run(w, "test", task!, DESK, "k1")).toEqual(asked)
  // The same one that waits already is the same one, and another place is another one.
  expect((await run(w, "test", task!, PERSON)).id).toBe("C1")
  expect((await run(w, "test")).id).toBe("C2")
  expect(w.store.openChecks().map(({ id, name, task, state, by }) => [id, name, task, state, by])).toEqual([["C1", "test", task!, "waiting", DESK], ["C2", "test", null, "waiting", DESK]])
  expect(await w.kernel.would({ kind: "check.run", name: "all" }, DESK)).toMatchObject({ ok: true })
  expect(w.store.openChecks()).toHaveLength(2)
})

test("nothing is asked for that could not run, and not without end", async () => {
  const w = world(), { tasks: [task] } = await w.running([{}, { paths: ["src/b.ts"] }])
  w.until(task!, "merge")
  w.step(task!)
  no(await run(w, "test", task!), "is merged")
  for (let n = 0; n < 20; n++) w.store.askCheck(`other-${n}`, null, PERSON)
  no(await run(w, "test"), "20 checks wait already")
  for (const { id } of w.store.openChecks()) w.store.endCheck(id, "passed", "")
  await w.kernel.run({ kind: "pause" }, PERSON)
  no(await run(w, "test"), "Nothing starts now")
})
