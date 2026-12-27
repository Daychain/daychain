import { expect, test } from "bun:test"
import type { Computer } from "../../src/contract"
import { putBeside, SKILLS_FOLDER } from "../../src/memory/beside"

function box(fails = false) {
  const written: Record<string, string> = {}, ran: string[][] = []
  const computer = { writeFile: async (path: string, text: string) => { written[path] = text }, exec: async (command: string[]) => { ran.push(command); if (fails) throw new Error("no such program"); return {} } } as unknown as Computer
  return { computer, written, ran }
}

test("the files of a skill lie beside the project, and its programs may run", async () => {
  const { computer, written, ran } = box()
  expect(await putBeside(computer, { name: "releasing", files: [{ path: "scripts/run.sh", text: "#!/bin/sh\necho hi\n" }, { path: "references/steps.md", text: "STEP" }] })).toBe(`${SKILLS_FOLDER}/releasing`)
  expect(written).toEqual({ [`${SKILLS_FOLDER}/releasing/scripts/run.sh`]: "#!/bin/sh\necho hi\n", [`${SKILLS_FOLDER}/releasing/references/steps.md`]: "STEP" })
  expect(ran).toEqual([["chmod", "+x", "--", `${SKILLS_FOLDER}/releasing/scripts/run.sh`]])
  expect(await putBeside(box(true).computer, { name: "releasing", files: [{ path: "run.sh", text: "#!/bin/sh\n" }] })).toBe(`${SKILLS_FOLDER}/releasing`)
})

test("nothing is written outside the folder of the skill", async () => {
  const { computer, written } = box()
  expect(await putBeside(computer, { name: "one", files: [{ path: "../two/x.sh", text: "X" }, { path: "../../../etc/profile", text: "X" }, { path: "..", text: "X" }] })).toBeNull()
  expect(await putBeside(computer, { name: "../..", files: [{ path: "x.sh", text: "X" }] })).toBeNull()
  expect(await putBeside(computer, { name: "plain", files: [] })).toBeNull()
  expect(written).toEqual({})
})
