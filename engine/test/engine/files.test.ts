// What stands in the project itself and makes trouble: large files, too much of it, and odd names.

import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { truncateSync, writeFileSync } from "node:fs"
import { weigh } from "../../src/computer/source"
import type { Computer } from "../../src/contract"
import { listFiles } from "../../src/run/collect"
import type { Bench } from "../git/helpers"
import { world, type World } from "./support"

let w: World | null = null
afterEach(async () => { await w?.close(); w = null })
const sum = "a".repeat(64), MB = 1024 ** 2

/** A project with these files from the start. */
const holds = (files: Record<string, string>, more: (at: Bench) => void = () => {}) => (_: string, at: Bench): void => { at.write(files); more(at); at.commit("more"); at.git("branch", "-f", "agents") }

test("odd names that the project has stop nothing", async () => {
  w = await world({ before: holds({ "docs/back\\slash.txt": "x\n", "docs/two\nlines.txt": "x\n" }) })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(w.file("docs/back\\slash.txt")).toBe("x")
}, 40_000)

test("a file above 100 MB stays out of the computers, on record once and told to whoever works there", async () => {
  w = await world({ before: holds({}, at => { writeFileSync(join(at.repo, "film.bin"), ""); truncateSync(join(at.repo, "film.bin"), 101 * MB) }) })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(await w.ended(await w.goal())).not.toBe("paused")
  const told = w.seats.filter(({ role }) => role === "coder" || role === "tester").map(({ spec }) => spec.brief.includes("missing in your computer") && spec.brief.includes("film.bin (101 MB)"))
  expect(told.length).toBeGreaterThan(3)
  expect(told.every(Boolean)).toBe(true)
  expect(w.engine.read.decisions(0).filter(({ summary }) => summary.startsWith("Left out of every computer")).map(({ summary }) => summary)).toEqual(["Left out of every computer: film.bin (101 MB)"])
}, 90_000)

test("a project that no computer can hold is named before anybody is asked or paid, and works once it is put right", async () => {
  w = await world({ profile: "autonomy: { plan: ask, change: auto, merge: auto }", before: (_, at) => {
    // The two names are one file on a Mac, so only git holds both.
    at.git("update-index", "--add", "--cacheinfo", `100644,${at.git("hash-object", "-w", "README.md")},readme.md`)
    at.git("commit", "-q", "-m", "two names")
    at.git("branch", "-f", "agents")
  } })
  const goal = await w.goal()
  expect(await w.ended(goal)).toBe("paused")
  expect(w.engine.read.goal(goal)!.reason).toBe('"README.md" and "readme.md" differ only in letter case or accents. Some computers treat them as one file. Rename one of them in the project first, and commit that. Then send the plan back to go on.')
  expect(w.engine.read.questions()).toEqual([])
  expect(w.seats).toEqual([])
  w.bench.git("rm", "-q", "--cached", "readme.md")
  w.bench.git("commit", "-q", "-m", "one name")
  w.bench.git("branch", "-f", "agents")
  await w.engine.run({ kind: "plan.reject", goal, note: "It is renamed." }, "person:ana")
  await w.until("the question about the goal", () => w!.engine.read.questions().length === 1)
}, 40_000)

describe("the size of a project", () => {
  test("counts what is copied, and names the largest files", () => {
    expect(weigh(new Map([["film.bin", 101 * MB], ["a", 1], ["node_modules/x", 5000 * MB]]))).toEqual({ large: ["film.bin (101 MB)"], fault: null })
    const { fault } = weigh(new Map([...Array.from({ length: 11 }, (_, n): [string, number] => [`part-${n}`, 95 * MB + n]), ["small", 1]]))
    expect(fault).toContain("larger than 1 GB")
    expect(fault).toContain("The largest files are part-10 (96 MB), part-9 (96 MB), part-8 (96 MB).")
  })
})

test("the list of a computer is read as sha256sum writes it on Linux", async () => {
  const text = `${sum}  ./plain\n\\${sum}  ./back\\\\slash\n\\${sum}  ./two\\nlines\n${sum}  ./run.sh\n\0= run\0./run.sh\0./back\\slash\0= other\0./li\nnk\0`
  const computer = { recipe: { workdir: "/work" }, exec: async () => ({ exitCode: 0, stderr: "" }), readFile: async () => new TextEncoder().encode(text) } as unknown as Computer
  const { files, other } = await listFiles(computer)
  expect([...files]).toEqual([["plain", { hash: sum, run: false }], ["back\\slash", { hash: sum, run: true }], ["two\nlines", { hash: sum, run: false }], ["run.sh", { hash: sum, run: true }]])
  expect([...other]).toEqual(["li\nnk"])
})
