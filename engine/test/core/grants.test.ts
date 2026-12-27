import { expect, test } from "bun:test"
import type { Role } from "../../src/contract"
import { askGrant, writeGrant } from "../../src/core"
import { profileOf, spec } from "./helpers"

const ROLES: Role[] = ["planner", "tester", "coder", "senior", "reviewer", "signer", "user_tester", "rescuer", "explorer", "orchestrator"]
const profile = profileOf("paths: { locked: [infra/**] }"), task = spec({ paths: ["src/**"], testPaths: ["test/list.ts"] })

test("only those who make a task can write, run or speak, and judges never can", () => {
  for (const role of ROLES) {
    const grant = askGrant(role, "T1"), makes = ["tester", "coder", "senior"].includes(role)
    expect([role, grant.run, grant.sayTo, grant.tools.includes("write"), grant.tools.includes("run"), grant.tools.includes("say")]).toEqual([role, makes ? "any" : "none", makes ? "task" : "none", makes, makes, makes])
    expect(grant.write).toEqual([])
    if (!makes) expect(grant.memory).not.toBe("propose")
  }
})

test("a tester never reaches the code and a coder never the tests", () => {
  expect(writeGrant("tester", "T1", task, profile)).toMatchObject({ write: ["test/list.ts"], deny: expect.arrayContaining(["src/**", "infra/**", ".daychain/**"]) })
  for (const role of ["coder", "senior"] as const) expect(writeGrant(role, "T1", task, profile)).toMatchObject({ write: ["src/**"], deny: expect.arrayContaining(["test/list.ts", "infra/**", ".daychain/**"]) })
})

test("the user tester gets no source, no memory and no tool of this server", () => {
  expect(askGrant("user_tester", null)).toEqual({ role: "user_tester", task: null, write: [], deny: [], tools: [], source: false, run: "none", sayTo: "none", memory: "none" })
})

test("a grant is a copy, so changing one changes no other", () => {
  askGrant("coder", "T1").tools.push("everything")
  expect(askGrant("coder", "T1").tools).not.toContain("everything")
})
