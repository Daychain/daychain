import { afterAll, expect, test } from "bun:test"
import type { Patch } from "../../src/contract"
import { withScratch } from "../../src/git/command"
import { treePatch } from "../../src/git/patch"
import { partsOf } from "../../src/look/brief"
import { patchOf } from "../core/helpers"
import { bench } from "../git/helpers"
import { cleanUp, looking } from "./support"

afterAll(cleanUp)

test("two tries are compared by what differs between them, not by what others merged in between", async () => {
  const b = bench({ "src/list.ts": "one\ntwo\nthree\n", "src/other.ts": "a\n" }), repository = await b.open("agents"), w = looking({ over: { host: () => repository.host } }), { tasks: [task = "", second = ""] } = await w.running([{ paths: ["src/**"] }, { paths: ["src/**"] }])
  const start = b.git("rev-parse", "main"), change = async (from: string, files: Record<string, string>): Promise<Patch> => {
    b.git("checkout", "-q", "--detach", from); const after = b.commit("a try", files); b.git("checkout", "-q", "main")
    return withScratch(repository.host, false, git => treePatch(git, from, after))
  }
  const first = await change(start, { "src/list.ts": "one\nTWO\nthree\n" }), later = b.commit("somebody else's", { "src/other.ts": "a\nb\n" })
  const next = await change(later, { "src/list.ts": "one\nTwo!\nthree\n", "src/new.ts": "new\n" })
  const one = w.step(task, { kind: "ok", patch: first, base: start }).attempt!
  w.step(task, { kind: "refused", reason: "check", detail: "It failed." })
  const other = w.step(task, { kind: "ok", patch: next, base: later }).attempt!

  // The later one took the place of the first, and the first can be seen all the same.
  expect(w.look.patch(one)).toEqual({ attempt: one, task, part: "code", base: start, patch: first })
  expect(w.look.patch(other).patch).toEqual(next)
  const found = await w.look.between(one, other)
  expect(found).toMatchObject({ part: "code", apart: false })
  expect(found.patch.files.map(file => file.path).toSorted()).toEqual(["src/list.ts", "src/new.ts"])
  expect(found.patch.text).toContain("-TWO\n+Two!")
  expect(found.patch.text).not.toContain("other.ts")
  expect((await w.look.between(other, other)).patch.files).toEqual([])
  // Back and forth say the same the other way round.
  expect((await w.look.between(other, one)).patch.text).toContain("-Two!\n+TWO")

  // Somebody rewrote the same lines, so the first one fits nowhere any more. It is said, and only the files of the two are shown.
  const rewritten = b.commit("rewritten", { "src/list.ts": "1\n2\n3\n", "src/other.ts": "c\n" }), last = await change(rewritten, { "src/list.ts": "1\n2\n3!\n" })
  w.step(task, { kind: "refused", reason: "check", detail: "It failed." })
  const third = w.step(task, { kind: "ok", patch: last, base: rewritten }).attempt!, apart = await w.look.between(one, third)
  expect(apart.apart).toBe(true)
  expect(apart.patch.files.map(file => file.path)).toEqual(["src/list.ts"])

  // What cannot be compared says why.
  const elsewhere = w.step(second, { kind: "ok", patch: first, base: start }).attempt!
  await expect(w.look.between(one, elsewhere)).rejects.toThrow("Only tries of one task can be compared.")
  await expect(w.look.between(one, 999)).rejects.toThrow("There is no attempt 999.")
  w.close(); b.close()
})

test("a try that was refused keeps what it handed in, one that handed in nothing says so, and tests are not compared with code", async () => {
  const w = looking({ over: { host: () => ({}) as never } }), { tasks: [task = ""] } = await w.running([{ paths: ["src/a.ts"], testPaths: ["test/a.test.ts"] }]), tests = w.step(task).attempt!
  const outside = w.step(task, { kind: "ok", patch: patchOf(["elsewhere.ts"]), base: "c0" }).attempt!
  expect(w.store.attempt(outside)!.outcome).toBe("refused")
  expect(w.look.patch(outside).patch.files[0]!.path).toBe("elsewhere.ts")
  const failed = w.step(task, { kind: "refused", reason: "check", detail: "It failed.", whole: { patch: patchOf(["src/a.ts"], 7), base: "c0" } }).attempt!
  expect(w.look.patch(failed).patch.files).toEqual(patchOf(["src/a.ts"], 7).files)
  await expect(w.look.between(tests, failed)).rejects.toThrow(`Attempt ${tests} wrote the tests and the other one the code`)
  const nothing = w.step(task, { kind: "infra", detail: "Gone.", cause: "model" }).attempt!
  expect(() => w.look.patch(nothing)).toThrow(`Attempt ${nothing}, by the coder, has no change on record.`)
  w.close()
})

test("a change that is too large to be kept is named with its files, and cannot be compared", async () => {
  const w = looking({ over: { host: () => ({}) as never } }), { tasks: [task = ""] } = await w.running([{ paths: ["src/a.ts"] }]), huge = { ...patchOf(["src/a.ts"], 99_999), text: Array.from({ length: 200_000 }, (_, n) => `+line ${n} ${Math.random()}`).join("\n") }
  const one = w.step(task, { kind: "ok", patch: huge, base: "c0" }).attempt!
  expect(w.look.patch(one).patch).toEqual({ ...huge, text: "" })
  await expect(w.look.between(one, one)).rejects.toThrow("too large to be kept")
  w.close()
})

test("a brief keeps which rules, notes and skills went in, in the version of that moment", async () => {
  const w = looking(), { goal, tasks: [task = ""] } = await w.running(), row = w.store.task(task)!
  const work = { revision: "0123456789abcdef", task: row, contract: w.store.contract(goal), tests: patchOf(["test/a.test.ts"]), change: null } as never
  const brief = { system: "You write code.", text: "Do it.", receipt: { bytes: 21, included: ["doc:AGENTS.md", `task:${task}`, "tests", "file:src/a.ts#outline", "memory:note-1"], offered: ["skill:tidy", "memory:gone", "handoff:2"] } }
  const parts = partsOf(brief, { role: "coder", work, skills: [{ name: "tidy", body: "Tidy up." }], memory: { read: id => (id === "note-1" ? { title: "A", body: "B" } : null) as never } })
  expect(parts.map(({ kind, name, whole }) => [kind, name, whole])).toEqual([["instructions", "coder", true], ["doc", "AGENTS.md", true], ["task", task, true], ["tests", "tests", true], ["file", "src/a.ts#outline", true], ["memory", "note-1", true], ["skill", "tidy", false], ["memory", "gone", false], ["handoff", "2", false]])
  const version = (kind: string, name: string) => parts.find(part => part.kind === kind && part.name === name)!.version
  expect([version("doc", "AGENTS.md"), version("file", "src/a.ts#outline"), version("memory", "gone"), version("handoff", "2")]).toEqual(["0123456789ab", "0123456789ab", null, null])
  for (const [kind, name] of [["instructions", "coder"], ["skill", "tidy"], ["memory", "note-1"], ["task", task]] as const) expect(version(kind, name)).toMatch(/^[0-9a-f]{12}$/)

  const attempt = w.step(task).attempt!
  expect(() => w.look.brief(attempt)).toThrow(`What the agent of attempt ${attempt} was told was not kept.`)
  w.store.keepBrief(attempt, { revision: "0123456789abcdef", bytes: 21, parts })
  expect(w.look.brief(attempt)).toEqual({ attempt, revision: "0123456789abcdef", bytes: 21, parts })
  expect(() => w.look.brief(999)).toThrow("There is no attempt 999.")
  w.close()
})
