// A way back from every change to the files, on this machine and without git.

import { afterAll, expect, test } from "bun:test"
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import * as factory from "../src/index"
import type { Resolution, Where } from "../src/contract"
import { clean, good, here, project, put, yes } from "./disk"
import { FACTORY, smallest, type Texts } from "./help"

afterAll(clean)

const skill = (says: string): string => `---\nname: prices\ndescription: Helps.\n---\n${says}\n`
async function made(texts: Texts = {}): Promise<Where> {
  const where = here(project(Object.fromEntries(Object.entries(smallest(texts)).map(([path, text]) => [`.daychain/${path}`, text])), "https://github.com/acme/todo.git"))
  await yes(where, good(await factory.apply(where, { files: [], says: [] })))
  return where
}
const write = async (where: Where, part: string, text: string): Promise<Resolution> => good(await factory.apply(where, good(await factory.edit(where, part, text)).change))
const go = async (where: Where, id: Parameters<typeof factory.back>[1] = null): Promise<Resolution> => good(await factory.apply(where, good(await factory.back(where, id)).change))
const main = (where: Where): string => readFileSync(join(where.tree, "factory.yaml"), "utf8")
const list = async (where: Where): Promise<unknown[]> => (await factory.history(where)).map(({ says, counted, now }) => [says[0], counted, now])

test("the last change is taken back as a whole, and that can be taken back too", async () => {
  const where = await made({ "skills/prices/SKILL.md": skill("With tax."), "skills/prices/more.md": "10 euro\n" }), before = await factory.resolve(where)
  good(await factory.apply(where, good(await factory.remove(where, "skills/prices")).change))
  const change = good(await factory.back(where, null))
  expect(change.change.files.map(file => file.path).sort()).toEqual([".daychain/skills/prices/SKILL.md", ".daychain/skills/prices/more.md"])
  expect([change.change.says[0], change.asks]).toEqual([expect.stringMatching(/^Goes back to the files of \d{4}-\d\d-\d\d \d\d:\d\d \(UTC\)\.$/), []])
  expect((await go(where)).asked!.digest).toBe(before.asked!.digest)
  expect(existsSync(join(where.tree, "skills/prices/more.md"))).toBe(true)
  await go(where)
  expect(existsSync(join(where.tree, "skills/prices/SKILL.md"))).toBe(false)
})

test("each version says what it did, whether it counted, and which one is there now", async () => {
  const where = await made()
  await write(where, "factory", `${FACTORY}  limits: { slots: 3 }\n`)
  const waiting = await write(where, "factory", `${FACTORY}  limits: { diffLines: 9000 }\n`)
  expect(waiting.state).toBe("waiting")
  expect(await list(where)).toEqual([["Changes the main file of the factory.", false, true], ["Changes the main file of the factory.", true, false], ["The files as they were first seen.", true, false]])
  // The last one that counted, and not the one that waits.
  expect((await go(where)).state).toBe("ready")
  expect(main(where)).toContain("slots: 3")
  const first = (await factory.history(where)).find(item => item.says[0]!.startsWith("The files as"))!
  await go(where, first.id)
  expect(main(where)).toBe(FACTORY)
  expect(good(await factory.back(where, first.id)).change).toEqual({ files: [], says: ["The files say this already."] })
})

test("what somebody wrote by hand is kept before a change writes over it, and a file with a mistake is not", async () => {
  const where = await made(), own = `${FACTORY}  limits: { slots: 5 }\n`
  put(where.tree, { "factory.yaml": own })
  await write(where, "factory", `${FACTORY}  limits: { slots: 2 }\n`)
  expect((await list(where))[1]).toEqual(["Files were changed without Daychain.", true, false])
  await go(where)
  expect(main(where)).toBe(own)
  // A mistake by hand is taken back to what last worked.
  put(where.tree, { "factory.yaml": "name: [\n" })
  expect((await factory.resolve(where)).state).toBe("broken")
  expect((await go(where)).state).toBe("ready")
  expect([main(where), JSON.stringify(await list(where)).includes("name: [")]).toEqual([own, false])
})

test("going back to something less careful asks like any other change", async () => {
  const less = `${FACTORY}  limits: { diffLines: 9000 }\n`, where = await made()
  await write(where, "factory", less)
  const id = (await factory.history(where))[0]!.id
  await go(where)
  const change = good(await factory.back(where, id))
  expect(change.asks.map(ask => ask.key)).toEqual(["limits.diffLines"])
  expect((await go(where, id)).state).toBe("waiting")
})

test("only the files of the factory are kept, up to 40 versions and always one that counted", async () => {
  const where = await made({ "README.md": "About.\n" })
  for (let round = 0; round < 42; round++) await write(where, "factory", `${FACTORY}  limits: { diffLines: ${9000 + round} }\n`)
  const all = await factory.history(where)
  expect([all.length, all.at(-1)!.counted, all.filter(item => item.counted).length]).toEqual([41, true, 1])
  put(where.tree, { "README.md": "Changed.\n" })
  await go(where)
  expect([main(where), readFileSync(join(where.tree, "README.md"), "utf8")]).toEqual([FACTORY, "Changed.\n"])
  // Whoever changed the kept copy changed what somebody would go back to.
  const kept = join(where.home, "factories", (await factory.resolve(where)).factory.id!, "history.json")
  await write(where, "factory", `${FACTORY}  limits: { slots: 3 }\n`)
  const found = JSON.parse(readFileSync(kept, "utf8")) as { contents: Record<string, string> }
  writeFileSync(kept, JSON.stringify({ ...found, contents: Object.fromEntries(Object.keys(found.contents).map(key => [key, "eA=="])) }))
  expect(await factory.back(where, null)).toMatchObject({ ok: false, problems: [{ what: "the kept version is damaged" }] })
  rmSync(kept)
  expect([await factory.history(where), await factory.back(where, null)]).toMatchObject([[], { ok: false, problems: [{ what: "there is nothing to go back to" }] }])
}, 30_000)
