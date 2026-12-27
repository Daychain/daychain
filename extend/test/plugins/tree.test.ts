import { afterEach, expect, test } from "bun:test"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { imagine, openTree, type Texts } from "../../plugins/tree"
import { clean, factory, fault, skill, value } from "./help"

afterEach(clean)
const tried = async (where: Awaited<ReturnType<typeof factory>>["where"], texts: Texts) => { const opened = await openTree(where); if (!opened.ok) throw new Error(fault(opened)); return imagine(opened.reading, where, texts, ["A change."]) }

test("a change that breaks the factory is refused with the file and the reason", async () => {
  const { where } = await factory(), broken = await tried(where, { "skills/notes/SKILL.md": skill("other-name") })
  expect(broken.ok).toBe(false)
  expect(broken.ok || broken.problems.map(item => item.file)).toEqual(["skills/notes/SKILL.md"])
})

test("only what this change would ask is named, and not what waits already", async () => {
  const { where } = await factory(), path = join(where.tree, "factory.yaml"), own = readFileSync(path, "utf8")
  writeFileSync(path, own.replace("  judges: same-model\n", "  judges: same-model\n  budgets: { dayUsd: 500 }\n"))
  // One that names a judge is read by him, and that asks. One that names nobody goes to those who make things.
  expect(value(await tried(where, { "skills/notes/SKILL.md": skill("notes", "Step by step.", "metadata: { roles: reviewer }\n") })).asks.map(ask => ask.key)).toEqual(["judging"])
  expect(value(await tried(where, { "skills/notes/SKILL.md": skill("notes") })).asks).toEqual([])
  expect(value(await tried(where, { "skills/notes/SKILL.md": skill("notes", "Step by step.", "metadata: { roles: coder }\n") })).asks).toEqual([])
  const more = value(await tried(where, { "factory.yaml": readFileSync(path, "utf8").replace("dayUsd: 500", "dayUsd: 500, dayMinutes: 9000") }))
  expect(more.asks.map(ask => ask.key)).toEqual(["budgets.dayMinutes"])
  // Nothing was written.
  expect(readFileSync(path, "utf8")).toContain("{ dayUsd: 500 }")
})
