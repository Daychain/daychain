import { expect, test } from "bun:test"
import { type Correct, rescueTask, type RescueInput } from "../../src/plan/rescue"
import type { NewDecision } from "../../src/core"
import type { PlanStore, PlanTask } from "../../src/plan/tasks"
import { attempt, four, patch, pick, rules, scripted, spec, task } from "./helpers"

const store = (plan: PlanTask[] = [task("T1")]): PlanStore & { changes: unknown[]; decisions: NewDecision[] } => {
  const changes: unknown[] = [], decisions: NewDecision[] = []
  return { changes, decisions, plan: () => plan, change: (_goal, change, decision) => { changes.push(change); decisions.push(decision); return { ok: true, note: "" } } }
}
const input = (over: Partial<RescueInput> = {}): RescueInput => ({
  goal: "G1", task: "T1", attempts: [attempt(11), attempt(12, { detail: "cannot find src/row.ts" })], handoffs: [], findings: [], output: "1 test failed", tests: null, change: patch("src/list.ts"),
  past: [], answers: [], rules: rules(), rescuers: [pick("strong"), pick("strongest")], checkers: [pick("judge")], ...over,
})
const blank = { cause: "The task may not write the file it needs", evidence: [12], instruction: "", newTests: false, changes: {}, into: [], corrected: [] }
const approach = { ...blank, way: "new_approach", instruction: "Keep the rows in a map and render them in insertion order." }
const run = (models: ReturnType<typeof scripted>, over: Partial<RescueInput> = {}, plan = store(), correct: Correct = () => { throw new Error("Nothing is corrected here.") }) => {
  let n = 0
  return rescueTask({ models, store: plan, correct, newId: () => `N${++n}`, now: () => 77, actor: "agent:rescuer-1" }, input(over)).then(result => ({ result, plan }))
}

test("a new approach goes to the next author and is recorded with its evidence", async () => {
  const { result, plan } = await run(scripted({ ...approach, newTests: true }))
  expect(result).toMatchObject({ result: "new_approach", newTests: true, instruction: approach.instruction, rescue: { way: "new_approach", cause: blank.cause }, decision: { class: "engineering", task: "T1", why: "The task may not write the file it needs. Seen in attempt 12." } })
  expect(plan.changes).toEqual([])
})

test("a repair is checked against the whole plan, then stored with its decision", async () => {
  const models = scripted({ ...blank, way: "repair", changes: { fulfils: ["VAL-LIST-001"] } }, { ...blank, way: "repair", changes: { paths: ["src/list.ts", "src/row.ts"] } })
  const { result, plan } = await run(models)
  expect(models.asked[1]?.prompt).toContain("VAL-LIST-002 is not fulfilled by any task")
  expect(result.result).toBe("repair")
  expect(plan.changes).toMatchObject([{ update: [{ id: "T1", spec: { paths: ["src/list.ts", "src/row.ts"] } }], add: [], cancel: [] }])
  expect(plan.decisions).toMatchObject([{ class: "scope", summary: "Changed T1: paths", why: expect.stringContaining("attempt 12") }])
})

test("when the plan is not open for the change, that is said and nothing is claimed", async () => {
  const closed: ReturnType<typeof store> = { ...store(), change: () => ({ ok: false, note: "T1 is being worked on." }) }
  expect((await run(scripted({ ...blank, way: "repair", changes: { paths: ["src/list.ts", "src/row.ts"] } }), {}, closed)).result).toMatchObject({ result: "not_applied", detail: "T1 is being worked on." })
})

test("a split replaces the task by its parts", async () => {
  const { fixOf: _, ...base } = spec(), part = (key: string, fulfils: string[]) => ({ ...base, key, kickoff: "This is one half of it.", title: `Part ${key}`, fulfils, paths: [`src/${key}.ts`], testPaths: [`test/${key}.test.ts`] })
  const { result, plan } = await run(scripted({ ...blank, way: "split", into: [part("a", ["VAL-LIST-001", "VAL-LIST-002"]), part("b", ["VAL-LIST-003", "VAL-ADD-001"])] }))
  expect(result).toMatchObject({ result: "split", rescue: { instruction: "Split T1 into N1, N2" } })
  expect(plan.changes).toMatchObject([{ cancel: ["T1"], add: [{ id: "N1" }, { id: "N2" }] }])
})

test("only what the plan can do without is dropped", async () => {
  const drop = { ...blank, way: "drop" }
  expect((await run(scripted(drop, drop, drop))).result.result).toBe("parked")
  const { result, plan } = await run(scripted(drop), {}, store([task("T1"), task("T2", { paths: ["src/b.ts"], testPaths: ["test/b.ts"] })]))
  expect(result.result).toBe("drop")
  expect(plan.changes).toMatchObject([{ cancel: ["T1"] }])
})

test("parking gives a plain reason and never a question", async () => {
  const models = scripted({ ...blank, way: "park", instruction: "Should the owner buy a licence for the map service?" }, { ...blank, way: "park", instruction: "The map service cannot be reached from here, so the map stays empty." })
  const { result } = await run(models)
  expect(models.asked[1]?.prompt).toContain("do not ask anything")
  expect(result).toMatchObject({ result: "parked", reason: "The map service cannot be reached from here, so the map stays empty.", decision: { class: "engineering", summary: "Parked T1" } })
})

test("how many rescues a task gets is counted in one place, which is not here", async () => {
  const past = [{ way: "repair", cause: "a path was missing.", instruction: "x" }, { way: "new_approach", cause: "the tests race.", instruction: "y" }], models = scripted(approach)
  // A person gave the task new tries. What was done before is still told, but does not end it.
  expect((await run(models, { past })).result).toMatchObject({ result: "new_approach" })
  expect(models.asked[0]!.prompt).toContain("the tests race")
})

test("the second rescue uses a stronger model and may not repeat the first", async () => {
  const past = [{ way: "new_approach", cause: "x", instruction: approach.instruction }]
  const models = scripted(approach, { ...approach, instruction: "Write the rows to disk first and read the whole file back for every request." })
  expect((await run(models, { past })).result.result).toBe("new_approach")
  expect(models.asked[0]?.pick.model).toBe("strongest")
  expect(models.asked[1]?.prompt).toContain("this was tried before")
})

test("the cause must rest on recorded attempts, and fields must fit the choice", async () => {
  const models = scripted({ ...approach, evidence: [99] }, { ...approach, changes: { paths: ["src/a.ts"] } }, { ...blank, way: "repair", changes: { owner: "me" } })
  expect((await run(models)).result.result).toBe("parked")
  expect(models.asked[1]?.prompt).toContain("99 is not one of the recorded attempts")
  expect(models.asked[2]?.prompt).toContain('"changes" does not belong to "new_approach"')
  const field = scripted({ ...blank, way: "repair", changes: { fixOf: "T9" } }, approach)
  await run(field)
  expect(field.asked[1]?.prompt).toContain('a field "fixOf" that a task does not have')
})

test("each choice brings exactly what it needs", async () => {
  const wrong = async (answer: object, fault: string) => { const models = scripted({ ...blank, ...answer }, approach); await run(models); expect(models.asked[1]?.prompt).toContain(fault) }
  await wrong({ way: "repair" }, '"changes" is empty, but "repair" needs it')
  await wrong({ way: "split" }, '"into" is empty, but "split" needs it')
  await wrong({ way: "new_approach", instruction: "try harder" }, '"instruction" is too short to act on')
  await wrong({ way: "repair", changes: { paths: ["src/list.ts", "src/row.ts"] }, newTests: true }, '"newTests" only belongs to "new_approach"')
  for (const changes of [null, [], "x"]) await wrong({ way: "repair", changes }, "answer.changes must be an object with the fields that change")
})

test("without a usable answer the task is parked with its last refusal; an outage is only an outage", async () => {
  expect((await run(scripted("?", "?", "?"))).result).toMatchObject({ result: "parked", reason: "Nobody found a repair that holds. It was last refused for: cannot find src/row.ts. Other work continues." })
  expect((await run(scripted(new Error("timeout")))).result).toMatchObject({ result: "infra", detail: "timeout" })
})

test("the rescuer sees what happened", async () => {
  const models = scripted(approach)
  const finding = { id: "F-1", task: "T1", assertion: null, by: 1, severity: "major" as const, where: "src/list.ts:1", example: "an example" }
  await run(models, { findings: [{ ...finding, what: "still broken", state: "open" }, { ...finding, what: "solved long ago", state: "fixed" }], handoffs: [{ attempt: 12, summary: "I gave up on rows", done: [], notDone: ["rows"], commands: [], issues: [], files: [], next: "", derived: false }] }, store([task("T1"), task("T2", { paths: ["src/b.ts"], testPaths: ["test/b.ts"] }), task("T3", {}, "canceled")]))
  expect(models.asked[0]?.prompt).toContain("Work on T2")
  expect(models.asked[0]?.prompt).toContain("still broken")
  for (const part of ["Work on T3", "solved long ago"]) expect(models.asked[0]?.prompt).not.toContain(part)
  expect(models.asked[0]).toMatchObject({ role: "rescuer", task: "T1", grant: { write: [] } })
  for (const part of ["I gave up on rows", "cannot find src/row.ts", "1 test failed", "VAL-LIST-001", "+++ b/src/list.ts"]) expect(models.asked[0]?.prompt).toContain(part)
})

const twoRows = 'After typing "milk" and pressing Add twice, the list shows two rows with the text milk.'
const correction = { ...blank, cause: "VAL-LIST-002 and VAL-LIST-003 cannot both be true", way: "correct", instruction: "VAL-LIST-002 wants one row for milk and VAL-LIST-003 wants two after the same steps.", corrected: [{ id: "VAL-LIST-002", behaviour: twoRows }] }
const yes = { contradiction: true, faithful: true, why: "The same steps cannot give one row and two rows." }

test("what was agreed and cannot all be true is put right when somebody else agrees", async () => {
  const asked: unknown[] = [], plan = store()
  const models = scripted({ ...correction, changes: { accept: ["Milk twice gives two rows"] } }, yes)
  const { result } = await run(models, {}, plan, (goal, changed, decision) => { asked.push([goal, changed, decision.class, decision.summary]); expect(decision.why).toContain(`It now says: ${twoRows}`); return { ok: true, note: "" } })
  expect(result).toMatchObject({ result: "correct", rescue: { way: "correct", instruction: correction.instruction } })
  expect(asked).toEqual([["G1", correction.corrected, "scope", "Corrected what was agreed, because it could not all be true: VAL-LIST-002"]])
  // The text of the task said the same wrong thing.
  expect(plan.changes).toMatchObject([{ update: [{ id: "T1", spec: { accept: ["Milk twice gives two rows"] } }] }])
  expect(models.asked.map(({ role, pick }) => [role, pick.model])).toEqual([["rescuer", "strong"], ["reviewer", "judge"]])
  expect(models.asked[1]!.prompt).toContain("Your list shows what VAL-LIST-002 says")
})

test("without that somebody, or with a doubt, what was agreed stays", async () => {
  for (const no of [{ ...yes, contradiction: false }, { ...yes, faithful: false }]) expect((await run(scripted(correction, no))).result).toMatchObject({ result: "not_applied", detail: expect.stringContaining(yes.why) })
  expect((await run(scripted(correction, new Error("The provider is busy.")))).result).toMatchObject({ result: "infra" })
  expect((await run(scripted(correction, yes), {}, store(), () => ({ ok: false, note: "VAL-LIST-002 was corrected before." }))).result).toMatchObject({ result: "not_applied", detail: "VAL-LIST-002 was corrected before." })
  const nobody = scripted(correction, approach)
  expect((await run(nobody, { checkers: [] })).result.result).toBe("new_approach")
  expect(nobody.asked[1]!.prompt).toContain("nobody is set who could check a correction")
})

test("a correction keeps to the rules for what people agree to", async () => {
  const models = scripted({ ...correction, corrected: [{ id: "VAL-NO-001", behaviour: twoRows }] }, { ...correction, corrected: [{ id: "VAL-LIST-002", behaviour: "The list works correctly after pressing Add twice." }] }, { ...correction, corrected: [{ id: "VAL-LIST-002", behaviour: four[1]!.behaviour }] })
  expect((await run(models)).result.result).toBe("parked")
  expect(models.asked[1]!.prompt).toContain("VAL-NO-001 is not one of the assertions of this task")
  expect(models.asked[2]!.prompt).toContain('correctly')
})
