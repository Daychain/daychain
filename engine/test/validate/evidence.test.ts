import { afterAll, describe, expect, test } from "bun:test"
import { appendFileSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Assertion, Evidence, ValidationRun } from "../../src/computer/contract.ts"
import { loadContractFile } from "../../src/validate/contract-file.ts"
import { createEvidence, type TesterRecord, verifyEvidence } from "../../src/validate/evidence.ts"
import { sourceRevision } from "../../src/validate/revision.ts"

const root = mkdtempSync(join(tmpdir(), "daychain-evidence-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const about = { kind: "http", assertion: "VAL-A-001", extension: "json", note: "n" } as const
const tester: TesterRecord = { harness: "h", model: "m", effort: "", version: "1", pictures: null, used: { billing: "metered", sessions: 0, unpriced: 0, fresh: 0, cached: 0, output: 0, usd: 0 } }
let made = 0
async function stored(change: (evidence: Evidence) => Evidence = (item) => item) {
  const store = await createEvidence(join(root, `r${++made}`))
  const evidence = await store.add(about, "{}")
  const run: ValidationRun = { id: "r", revision: "", startedAt: 0, endedAt: 0, model: "", cost: 0, verdicts: [{ assertion: "VAL-A-001", result: "pass", observed: "", evidence: [evidence.id] }], evidence: [change(evidence)], discovered: [] }
  const assertions: Assertion[] = [{ id: "VAL-A-001", title: "", behaviour: "", surface: "http", requires: ["http"] }]
  const digest = await store.writeIndex({ version: 1, assertions, tester, run, steps: {} })
  return { store, evidence, run, assertions, digest, path: join(store.dir, evidence.file) }
}

describe("stored evidence", () => {
  test("an untouched run has no faults, and the index leaves no half-written copy", async () => {
    const { store, run, assertions } = await stored()
    await store.writeIndex({ version: 1, assertions, tester, run, steps: {} })
    expect(await verifyEvidence(store.dir)).toEqual([])
    expect(readdirSync(store.dir).sort()).toEqual(["VAL-A-001", "index.json"])
  })
  test("a changed, longer, missing or replaced file is found", async () => {
    const changed = await stored()
    writeFileSync(changed.path, "[]")
    expect((await verifyEvidence(changed.store.dir))[0]).toContain("was changed")
    const longer = await stored()
    appendFileSync(longer.path, " ")
    expect((await verifyEvidence(longer.store.dir))[0]).toContain("3 bytes instead of 2")
    const missing = await stored()
    rmSync(missing.path)
    expect((await verifyEvidence(missing.store.dir))[0]).toContain("is missing")
    symlinkSync(changed.path, missing.path)
    expect((await verifyEvidence(missing.store.dir))[0]).toContain("not a plain file")
  })
  test("a record that points outside, or to nothing, is found", async () => {
    const outside = await stored((item) => ({ ...item, file: "../r1/index.json" }))
    expect((await verifyEvidence(outside.store.dir))[0]).toContain("outside")
    const unknown = await stored((item) => ({ ...item, id: "E9" }))
    expect((await verifyEvidence(unknown.store.dir))[0]).toContain("refers to E1")
    expect((await verifyEvidence(join(root, "none")))[0]).toContain("cannot be read")
  })
  test("an index that was rewritten is found with its digest", async () => {
    const { store, run, assertions, digest } = await stored()
    expect(await verifyEvidence(store.dir, digest)).toEqual([])
    await store.writeIndex({ version: 1, assertions, tester, run: { ...run, revision: "another source" }, steps: {} })
    expect(await verifyEvidence(store.dir)).toEqual([])
    expect(await verifyEvidence(store.dir, digest)).toEqual(["index.json was changed after the run."])
  })
  test("a verdict with the proof of another behaviour, or without the agreed proof, is found", async () => {
    const moved = await stored((item) => ({ ...item, assertion: "VAL-B-001" }))
    expect((await verifyEvidence(moved.store.dir)).join(" ")).toMatch(/folder of another behaviour.*belongs to VAL-B-001/)
    const { store, run, assertions } = await stored()
    await store.writeIndex({ version: 1, assertions: [{ ...assertions[0]!, requires: ["http", "log"] }], tester, run, steps: {} })
    expect(await verifyEvidence(store.dir)).toEqual(["VAL-A-001 passed without the agreed proof: log."])
  })
  test("a pass on a picture that the tester could not see is found", async () => {
    const { store, assertions, run } = await stored((item) => ({ ...item, kind: "screenshot" }))
    const seen = async (pictures: TesterRecord["pictures"]) => {
      await store.writeIndex({ version: 1, assertions: [{ ...assertions[0]!, surface: "web", requires: ["screenshot"] }], tester: { ...tester, pictures }, run, steps: {} })
      return verifyEvidence(store.dir)
    }
    expect(await seen({ seen: true, why: "" })).toEqual([])
    for (const pictures of [null, { seen: false, why: "" }]) expect((await seen(pictures))[0]).toContain("passed on a picture")
  })
  test("a file cannot be placed outside its folder, be empty, or join an older run", async () => {
    const { store } = await stored()
    expect(store.add({ ...about, assertion: "../x" }, "1")).rejects.toThrow("cannot be stored")
    expect(store.add({ ...about, extension: "/../../x" }, "1")).rejects.toThrow("cannot be stored")
    expect(store.add(about, "")).rejects.toThrow("empty")
    expect(store.add(about, new Uint8Array(65 * 1024 ** 2))).rejects.toThrow("larger than 64 MB")
    expect(createEvidence(store.dir)).rejects.toThrow()
  })
})

describe("the revision", () => {
  test("follows content and names, not dates", async () => {
    const project = mkdtempSync(join(root, "p-"))
    writeFileSync(join(project, "a.txt"), "x".repeat(700))
    writeFileSync(join(project, "b.txt"), "b")
    const first = await sourceRevision(project)
    utimesSync(join(project, "a.txt"), 0, 0)
    expect(await sourceRevision(project)).toBe(first)
    writeFileSync(join(project, "a.txt"), "x".repeat(699) + "y")
    const second = await sourceRevision(project)
    expect(second).not.toBe(first)
    renameSync(join(project, "b.txt"), join(project, "c.txt"))
    expect(await sourceRevision(project)).not.toBe(second)
  })
})

describe("the contract file", () => {
  test("the fixtures are valid, and a wrong file says what is wrong", async () => {
    const fixtures = join(import.meta.dir, "../../fixtures")
    expect((await loadContractFile(join(fixtures, "web-list.contract.yaml"))).assertions).toHaveLength(4)
    expect((await loadContractFile(join(fixtures, "notes-cli.contract.yaml"))).commands).toEqual({ notes: ["node", "notes.js"] })
    const bad = join(root, "bad.yaml")
    writeFileSync(bad, "commands: { Bad: [x], ok: [] }\nassertions: []\n")
    const message = await loadContractFile(bad).catch((error: Error) => error.message)
    for (const part of ["at least one behaviour", '"Bad"', "commands.ok"]) expect(message).toContain(part)
  })
})
