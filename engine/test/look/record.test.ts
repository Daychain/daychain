import { Database } from "bun:sqlite"
import { afterAll, expect, test } from "bun:test"
import { join } from "node:path"
import type { Principal } from "../../src/contract"
import { migrate, MIGRATIONS } from "../../src/core/schema"
import { openStore } from "../../src/core/store"
import { told } from "../../src/look/brief"
import { openBook } from "../../src/look/record"
import { tryOf } from "../../src/look/tries"
import { PERSON, profileOf } from "../core/helpers"
import { cleanUp, folder, looking } from "./support"

afterAll(cleanUp)

test("the second connection cannot change anything, and does not wait for the one that writes", async () => {
  const w = looking(); await w.goal()
  const book = openBook(w.file)
  for (const sql of ["DELETE FROM goal", "INSERT INTO setting VALUES('a', 'b')", "CREATE TABLE x(y)", "PRAGMA user_version = 99"]) expect(() => book.all(sql)).toThrow()
  // In the middle of a change it answers at once, with what was true before.
  const writer = new Database(w.file)
  writer.transaction(() => { writer.run("INSERT INTO goal(title, body, state, budget, by, created) VALUES('Half', '', 'planned', 1, 'person:ana', 1)"); expect(book.all("SELECT n FROM goal")).toHaveLength(1) }).immediate()
  expect(book.all("SELECT n FROM goal")).toHaveLength(2)
  writer.close(); book.close(); w.close()
  expect(() => openBook(join(w.dir, "none.db"))).toThrow()
})

test("the log of actions has everybody's commands, refused ones too, newest first or following on", async () => {
  const w = looking(), { tasks: [task = ""] } = await w.running()
  await w.kernel.run({ kind: "task.cancel", task: "T99", note: "" }, "agent:coder-1")
  await w.kernel.run({ kind: "task.cancel", task, note: "x".repeat(30_000) }, PERSON)
  const all = w.look.commands({ limit: 100 })
  expect(all.map(item => item.kind)).toEqual(["task.cancel", "task.cancel", "plan.approve", "task.create", "contract.freeze", "goal.create"])
  expect(all[1]).toMatchObject({ by: "agent:coder-1", action: { kind: "task.cancel", task: "T99" }, cut: null, ok: false, says: expect.stringMatching(/./) })
  // One that was too long to be kept whole says so and is not passed off as whole.
  expect(all[0]).toMatchObject({ by: PERSON, action: null, cut: expect.stringContaining(task) })
  expect(w.look.commands({ limit: 2 })).toEqual(all.slice(0, 2))
  expect(w.look.commands({ limit: 2, before: all[1]!.id })).toEqual(all.slice(2, 4))
  expect(w.look.commands({ limit: 2, after: all.at(-1)!.id })).toEqual([all[4]!, all[3]!])
  w.close()
})

test("the card of a question can still be read when it is settled", async () => {
  const w = looking(), goal = await w.goal(), task = (await w.add(goal)).id!, card = { shown: { what: "Send a letter" }, needs: "owner" } as never
  const id = w.store.addQuestion({ class: "operations", task, goal, question: "May it?", advice: "", options: [{ key: "yes", label: "Yes", means: "It is sent." }, { key: "no", label: "No", means: "It is not." }], card }, "outside:O1", {})
  expect(w.look.question(id)).toMatchObject({ state: "open", card })
  await w.kernel.run({ kind: "question.answer", question: id, option: "yes", text: "" }, PERSON)
  expect(w.look.questions({ limit: 10, state: "settled" })).toMatchObject([{ id, state: "answered", card }])
  const plain = w.store.addQuestion({ class: "legal", task, goal, question: "May we?", advice: "No.", options: [] }, `task:${task}`, {})
  expect(w.look.question(plain)).toMatchObject({ card: null })
  w.close()
})

test("an answered question says who answered what, and whether the work has gone on with it", async () => {
  const w = looking({ profile: profileOf("autonomy: { plan: ask, change: auto, merge: auto }") }), goal = await w.goal(), task = (await w.add(goal)).id!, ben: Principal = "person:ben", desk: Principal = "program:desk.for.ben"
  w.goalStep(goal, "plan", { kind: "ok" })
  const [{ id } = { id: "" }] = w.store.questions()
  expect(w.look.question(id)).toMatchObject({ id, goal, task: null, state: "open", answered: null, withdrawn: null })
  w.clock.now += 1000
  await w.kernel.run({ kind: "question.answer", question: id, option: "nonsense", text: "" }, "person:eve")
  // A program only passes it on. Whoever said yes to that is who answered.
  expect(await w.kernel.run({ kind: "question.answer", question: id, option: "yes", text: "Go on." }, desk)).toMatchObject({ ok: false, needsPerson: true })
  expect(await w.kernel.run({ kind: "question.answer", question: id, option: "yes", text: "Go on." }, desk, { yes: ben })).toMatchObject({ ok: true })
  expect(w.look.question(id)).toMatchObject({ state: "answered", answered: { by: ben, option: "yes", words: expect.stringContaining("Go on."), at: w.clock.now, state: "received" } })
  w.clock.now += 1000
  w.step(task)
  expect(w.look.question(id)).toMatchObject({ answered: { by: ben, state: "continued" } })
  // One that a cancel took back.
  const other = w.store.addQuestion({ class: "legal", task, goal, question: "May we?", advice: "No.", options: [] }, `task:${task}`, {})
  w.clock.now += 1000
  await w.kernel.run({ kind: "task.cancel", task, note: "" }, PERSON)
  const later = w.look.question(other)!
  expect(later).toMatchObject({ state: "withdrawn", answered: null, withdrawn: w.clock.now })
  expect(w.look.questions({ limit: 10 }).map(item => item.id)).toEqual([later.id, id])
  expect(w.look.questions({ limit: 10, state: "answered" }).map(item => item.id)).toEqual([id])
  expect(w.look.questions({ limit: 10, state: "open" })).toEqual([])
  expect(w.look.questions({ limit: 10, state: "settled" }).map(item => item.id)).toEqual([later.id, id])
  expect(w.look.questions({ limit: 1, before: Number(later.id.slice(1)) }).map(item => item.id)).toEqual([id])
  expect(w.look.questions({ limit: 10, goal })).toHaveLength(2)
  expect([w.look.questions({ limit: 10, goal: "G99" }), w.look.questions({ limit: 10, goal: "x" })]).toEqual([[], []])
  expect([w.look.question("Q99"), w.look.question("T1"), w.look.question("")]).toEqual([null, null, null])
  w.close()
})

test("a record from before tries and briefs were kept opens as it was, and shows the one change that it has", () => {
  const path = join(folder(), "old.db"), old = new Database(path)
  migrate(old, MIGRATIONS.slice(0, 4))
  old.run("INSERT INTO goal(n, title, body, state, budget, by, created) VALUES(1, 'Old', '', 'running', 5, 'system', 1)")
  old.run("INSERT INTO contract(goal, version, frozen_at, digest, assertions) VALUES(1, 1, 1, 'd', '[]')")
  old.run("INSERT INTO task(n, goal, spec, status, stage, position, updated) VALUES(1, 1, '{}', 'in_progress', 'review', 1, 1)")
  for (const id of [1, 2]) {
    old.run("INSERT INTO lease(id, goal, task, stage, boot, started, reserved, writes, ended) VALUES(?, 1, 1, 'code', 'b', 1, 0, '[]', 2)", [id])
    old.run("INSERT INTO attempt(id, lease, goal, task, stage, role, seat, harness, model, effort, route, started, ended, outcome) VALUES(?, ?, 1, 1, 'code', 'coder', 'coder-1', 'h', 'small', 'medium', '{}', 1, 2, 'refused')", [id, id])
  }
  const patch = { text: "+a", files: [{ path: "a", added: 1, removed: 0 }], digest: "d" }
  old.run("INSERT INTO change(task, part, attempt, digest, patch, base) VALUES(1, 'code', 2, 'd', ?, 'c0')", [JSON.stringify(patch)])
  old.close()
  const store = openStore(path, () => 10), book = openBook(path)
  expect(store.change("T1", "code")).toMatchObject({ attempt: 2, patch })
  expect(tryOf(book, 2)).toEqual({ attempt: 2, task: "T1", part: "code", base: "c0", patch })
  expect(tryOf(book, 1)).toBeNull()
  expect(told(book, 2)).toBeNull()
  book.close(); store.close()
  // Opening it again changes nothing more.
  openStore(path, () => 11).close()
})
