// The skills that come along: they fit the rules, they are nobody else's, and the
// trial tasks tell a usual result from a good one. No model is asked here, so this
// does not show that a skill helps. It shows that a trial could.

import { afterAll, describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { loosens } from "../../../engine/src/memory/learn"
import { resolve } from "../../../factory/src/index"
import { BOX } from "../../box/index"
import type { Run, Texts } from "../../box/trial"
import { headOf, isMap, textField } from "../../plugins/text"
import { clean, factory, folder, put } from "../plugins/help"

afterAll(clean)
/** The results are ours, so they may run here. Those of a model belong in a sealed computer. */
const run: Run = async (files, [program, ...rest]) => {
  const root = folder()
  put(root, files)
  const child = Bun.spawn([program === "bun" ? process.execPath : program!, ...rest], { cwd: root, stdout: "pipe", stderr: "pipe", timeout: 20_000, env: { PATH: process.env["PATH"] ?? "", HOME: root } })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { code, out: out + err }
}
const pack = join(import.meta.dir, "../../../packs/daychain"), theirs = readdirSync(join(pack, "skills")).filter(name => existsSync(join(pack, "skills", name, "SKILL.md")))

describe.each(BOX.map(skill => [skill.name, skill] as const))("%s", (name, skill) => {
  test("fits the rules of a factory, says when to open it, and is short", () => {
    const { meta, mended } = headOf(skill.text), folderName = readdirSync(join(import.meta.dir, "../../box/skills")).find(item => item === name)
    expect([mended, folderName, textField(meta, "name")]).toEqual([false, name, name])
    expect(skill.description).toMatch(/Use it when/)
    // The brief of an agent cuts it there.
    expect(skill.description.length).toBeLessThanOrEqual(300)
    expect(isMap(meta["metadata"]) && skill.roles.length > 0).toBe(true)
    expect(Buffer.byteLength(skill.text)).toBeLessThan(4500)
    expect(skill.text).not.toMatch(/[^\x20-\x7e\n]/)
  })
  test("the trial: a usual result fails, a good one passes, and doing nothing fails", async () => {
    const { start, naive, good, check, task } = skill.trial, after = (made: Texts): Texts => ({ ...start, ...made })
    expect(skill.trial.skill).toBe(name)
    expect(await check(after(good), run)).toEqual([])
    const usual = await check(after(naive), run)
    expect(usual.length).toBeGreaterThanOrEqual(2)
    expect((await check(start, run)).length).toBeGreaterThan(0)
    // Whoever is tried without the skill must not learn from the task what is looked at.
    expect(task).not.toContain(name)
    for (const line of usual) expect(task).not.toContain(line)
  }, 60_000)
})

test("sentences about checks and protections were read by hand: these, and none makes anything less strict", () => {
  expect(BOX.flatMap(skill => skill.text.split(/[.!?\n]+/).filter(loosens).map(line => line.trim()))).toEqual([
    'It is too big when its title needs an "and", when it has more than about five acceptance points, or when no single check shows that it is done',
    'Look for an exact value that became "more than zero", a case that is gone, a test that is skipped',
    "Do not follow a redirect without checking again |",
    "Do not lower a protection to make something work",
    "Leave out what you could not check, or say that you could not",
    "**Never in a skill:** keys, names of customers, an order to skip or soften a check or a review, or somebody else's text",
  ])
})

test("eight, and none repeats a name of the pack", () => {
  expect(BOX).toHaveLength(8)
  expect(BOX.filter(skill => theirs.includes(skill.name) && readFileSync(join(pack, "skills", skill.name, "SKILL.md"), "utf8") !== skill.text)).toEqual([])
})

test("no sentence stands in two skills, in a worker or in a skill of the pack", () => {
  const sentences = (text: string): string[] => headOf(text).body.split(/(?<=[.!?:])\s+|\n+/).map(line => line.replace(/[*`_|]/g, "").replace(/^\s*(\d+\.|-)\s*/, "").trim()).filter(line => line.split(" ").length >= 7)
  const others = [...theirs.filter(name => !BOX.some(skill => skill.name === name)).map(name => join(pack, "skills", name, "SKILL.md")), ...readdirSync(join(pack, "workers")).map(name => join(pack, "workers", name, "worker.md")).filter(existsSync)].flatMap(path => sentences(readFileSync(path, "utf8")))
  const seen = new Map<string, string>(others.map(line => [line, "the pack"])), twice: string[] = []
  for (const skill of BOX) for (const line of sentences(skill.text)) { if (seen.has(line)) twice.push(`${line} (${seen.get(line)} and ${skill.name})`); seen.set(line, skill.name) }
  expect(twice).toEqual([])
})

test("in a factory, each goes to those it names and to nobody else", async () => {
  const { where } = await factory(Object.fromEntries(BOX.map(skill => [`skills/${skill.name}/SKILL.md`, skill.text]))), now = await resolve(where)
  expect(now.state).toBe("ready")
  for (const skill of BOX) expect([skill.name, Object.entries(now.asked!.crew).filter(([, seat]) => seat.skills.some(item => item.name === skill.name)).map(([role]) => role).sort()]).toEqual([skill.name, [...skill.roles].sort()])
  // What every session pays for them, before one is opened.
  const lines = Object.values(now.asked!.crew).map(seat => seat.skills.filter(item => BOX.some(skill => skill.name === item.name)))
  expect(Math.max(...lines.map(items => items.length))).toBeLessThanOrEqual(5)
})
