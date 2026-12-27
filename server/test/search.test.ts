import { expect, test } from "bun:test"
import type { CallAt, ProjectPort } from "../../api/contract"
import { finder, searchHandlers } from "../src/search"

const caller = (projects: string[] | null = null) => (projects === null
  ? { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, signIn: "s", surface: "app" }
  : { kind: "program", person: { id: "anna", name: "Anna", role: "owner" }, program: { id: "p", name: "Helper", grant: { projects } }, signIn: "s", surface: "api", says: null })
const at = (projects: string[] | null = null) => ({ caller: caller(projects), signal: new AbortController().signal, now: 0, request: "r", port: null, options: {} }) as unknown as CallAt
const person = { kind: "person", id: "anna", name: "Anna", for: null, through: "app" }

/** Answers only what it is given, one row at a time so that the next part is asked for too. */
function port(id: string, has: Record<string, any[]>, fails = false): ProjectPort {
  return {
    id, kind: "engine", can: (name: string) => name in has,
    async read(name: string, { after }: { after?: string }) {
      if (fails) throw new Error("The engine does not answer.")
      const from = Number(after ?? 0), all = has[name]!
      return { items: all.slice(from, from + 1), next: from + 1 < all.length ? String(from + 1) : null, mark: null }
    },
  } as unknown as ProjectPort
}
const shop = port("shop", {
  "goals.list": [{ id: "G1", title: "People see the price", text: "With the tax in it.", updated: 10 }, { id: "G2", title: "Something else", text: "", updated: 99 }],
  "tasks.list": [{ id: "T1", title: "Show the price", reason: "merged", updated: 30 }],
  "questions.list": [{ id: "Q1", title: "May prices be rounded?", body: "Advice: no.", options: [{ label: "Leave the tax out" }], answered: { words: "With tax, please.", at: 40 }, opened: 5 }],
  "decisions.list": [{ id: "d_1", summary: "Prices have two decimals", why: "The TAX office wants it.", at: 20 }],
  "changes.list": [{ id: "T1", title: "Show the price", files: [{ path: "src/tax/price.ts" }], updated: 50 }],
  "messages.list": [{ id: "m_1", from: person, thread: "T1", body: `${"long ".repeat(100)}the tax comes last ${"and more ".repeat(100)}`, at: 60 }],
})
const club = port("club", { "goals.list": [{ id: "G1", title: "Members pay their tax", text: "", updated: 70 }] })
const search = (ports: ProjectPort[]) => searchHandlers({ ports: () => ports })["search.all"]!.run as (input: any, at: CallAt) => Promise<any>

test("every place is looked at, in every project, the newest first", async () => {
  const { items, next } = await search([shop, club])({ find: "Tax" }, at())
  expect(items.map((item: any) => `${item.project} ${item.kind} ${item.id}`)).toEqual(["club goal G1", "shop message m_1", "shop change T1", "shop question Q1", "shop decision d_1", "shop goal G1"])
  expect(next).toBeNull()
  expect(items[1].part).toContain("the tax comes last")
  expect(items[1].part.length).toBeLessThanOrEqual(600)
  expect(items[2]).toMatchObject({ title: "Show the price", part: "src/tax/price.ts" })
})
test("in parts, in one project, and only in those that a program may see", async () => {
  const find = search([shop, club]), first = await find({ find: "tax", limit: 2 }, at())
  expect(first.items).toHaveLength(2)
  expect((await find({ find: "tax", limit: 50, after: first.next }, at())).items).toHaveLength(4)
  expect((await find({ find: "tax", project: "club" }, at())).items).toHaveLength(1)
  expect((await find({ find: "tax" }, at(["club"]))).items.map((item: any) => item.project)).toEqual(["club"])
  await expect(find({ find: "tax", project: "shop" }, at(["club"]))).rejects.toThrow("no project with that id")
  await expect(find({ find: "  " }, at())).rejects.toThrow("Say which words.")
})
test("a silent project hides nothing of the others, and says so when it is asked for", async () => {
  const find = search([port("dead", { "goals.list": [] }, true), club])
  expect((await find({ find: "tax" }, at())).items).toHaveLength(1)
  await expect(find({ find: "tax", project: "dead" }, at())).rejects.toThrow("does not answer")
})
test("every word has to be there, wherever it stands", () => {
  const hit = finder("tax PRICE")
  expect(hit("The price", "with tax")).toBe("with tax")
  expect(hit("The price")).toBeNull()
  expect(finder("  ")("anything")).toBeNull()
})
