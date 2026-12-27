// What becomes of the skills of a factory while real goals run.

import { afterEach, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { ForEngine } from "../../../extend/src/line"
import { crewOf } from "../context/helpers"
import { finish, GOOD, world, type World } from "./support"

let w: World
afterEach(() => w?.close())
type Use = Parameters<ForEngine["used"]>[0]
const line = (used: Use[]): ForEngine => ({ tools: async () => [], settle: async () => { throw new Error("nothing is asked here") }, answers: async () => [], used: use => void used.push(use), close: () => {} })
const crew = crewOf({ skills: [{ skill: { name: "greeting-well", description: "How a greeting is worded.", body: "Say the name.", files: [{ path: "scripts/check.sh", text: "#!/bin/sh\necho fine\n" }] }, to: ["coder"] }, { skill: { name: "never-opened", description: "How something else is done." }, to: ["coder"] }] })

test("a skill counts as offered, as opened, and as a help once the work is on the branch, and its files are in the computer", async () => {
  const used: Use[] = [], said: string[] = [], files: string[] = []
  w = await world({ options: { crew, extend: async () => line(used) }, cast: { coder: async seat => {
    if (seat.task === "T1") {
      said.push((await seat.call("tool_call", { name: "ref_load", args: { ref: "skill:greeting-well" } })).text)
      for (const name of w.driver.left()) { const at = join(w.bench.dir, "computers", name, "skills/greeting-well/scripts/check.sh"); if (existsSync(at)) files.push(readFileSync(at, "utf8")) }
      // The first one opens it in vain: its work never goes in.
      if (seat.nth === 1) { await seat.call("write", { path: "src/greet.txt", content: "hello = Hi\n" }); return finish(seat, "I guessed.") }
    }
    await GOOD.coder(seat)
  } } })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(said[0]).toContain("Say the name.")
  expect(said[0]).toContain("/tmp/skills/greeting-well")
  expect(files).toEqual(["#!/bin/sh\necho fine\n", "#!/bin/sh\necho fine\n"])
  expect(w.bench.git("ls-tree", "-r", "--name-only", "agents")).not.toContain("check.sh")
  const [first, second] = w.engine.read.attemptsOf("T1").filter(attempt => attempt.role === "coder"), of = (what: Use["what"], part: string) => used.filter(use => use.what === what && use.part === part).map(use => use.attempt)
  expect(of("offered", "skills/greeting-well")).toEqual(w.engine.read.attempts(0).filter(attempt => attempt.role === "coder").map(attempt => attempt.id).sort((a, b) => a - b))
  expect(of("opened", "skills/greeting-well")).toEqual([first!.id, second!.id])
  expect(of("helped", "skills/greeting-well")).toEqual([second!.id])
  expect(used.filter(use => use.part === "skills/never-opened" && use.what !== "offered")).toEqual([])
  expect(used.find(use => use.what === "helped")).toMatchObject({ task: "T1" })
  expect(readdirSync(join(w.bench.dir, "computers"))).toEqual([])
}, 30_000)
