// Requests that a team saves to use again: files of the factory that stop nothing.

import { afterAll, expect, test } from "bun:test"
import { join } from "node:path"
import * as factory from "../src/index"
import type { Result, Where } from "../src/contract"
import { clean, good, here, project, yes } from "./disk"
import { draft, said, smallest, type Texts } from "./help"

afterAll(clean)

const WEEK = "---\ntitle: Weekly report\n---\nTell me what was finished for {{project}} by {{ day }}, and what {{project}} still needs.\n"
async function made(texts: Texts = {}): Promise<Where> {
  const where = here(project(Object.fromEntries(Object.entries(smallest(texts)).map(([path, text]) => [`.daychain/${path}`, text])), "https://github.com/acme/todo.git"))
  await yes(where, good(await factory.apply(where, { files: [], says: [] })))
  return where
}
const fault = (result: Result<unknown>): string => { if (result.ok) throw new Error("it went well"); return `${result.problems[0]!.what}. ${result.problems[0]!.fix}` }

test("they are read with their blanks, and a factory with them is the same factory", async () => {
  const where = await made({ "requests/weekly-report.md": WEEK, "requests/a.md": "---\ntitle: Again\n---\nDo it again.\n" })
  expect(await factory.requests(where)).toEqual([
    { id: "a", title: "Again", text: "Do it again.", blanks: [], version: expect.stringMatching(/^[0-9a-f]{12}$/) },
    { id: "weekly-report", title: "Weekly report", text: expect.stringContaining("Tell me"), blanks: ["project", "day"], version: expect.any(String) },
  ])
  const [without, withSome] = [smallest(), smallest({ "requests/weekly-report.md": WEEK })].map(texts => draft(texts))
  expect([withSome!.factory!.digest, said(withSome!, "warning", "error")]).toEqual([without!.factory!.digest, []])
})

test("one with a mistake is said and stops nothing", () => {
  const { problems, factory } = draft(smallest({ "requests/Big One.md": WEEK, "requests/bare.md": "No header.\n", "requests/empty.md": "---\ntitle: Empty\n---\n", "requests/nameless.md": "---\nabout: x\n---\nWords.\n" }))
  expect(factory).not.toBeNull()
  expect(problems.filter(item => item.level !== "shown").map(item => `${item.level} ${item.file}`)).toEqual(["warning requests/Big One.md", "warning requests/bare.md", "warning requests/empty.md", "warning requests/nameless.md"])
})

test("saving one makes its file, changing it needs its name, and it goes like any other part", async () => {
  const where = await made(), saved = good(await factory.saveRequest(where, { title: "Wöchentlicher Bericht: Laden", text: "Tell me about {{project}}." }))
  expect([saved.id, saved.asks, saved.change.files]).toMatchObject(["wochentlicher-bericht-laden", [], [{ path: ".daychain/requests/wochentlicher-bericht-laden.md", content: '---\ntitle: "Wöchentlicher Bericht: Laden"\n---\nTell me about {{project}}.\n' }]])
  expect(good(await factory.apply(where, saved.change)).state).toBe("ready")
  expect(fault(await factory.saveRequest(where, { title: "Wöchentlicher Bericht, Laden", text: "x" }))).toContain('there is a saved request "wochentlicher-bericht-laden" already')
  good(await factory.apply(where, good(await factory.saveRequest(where, { id: saved.id, title: "Report", text: "Tell me." })).change))
  expect(await factory.requests(where)).toMatchObject([{ id: saved.id, title: "Report", text: "Tell me.", blanks: [] }])
  good(await factory.apply(where, good(await factory.remove(where, `requests/${saved.id}`)).change))
  expect(await factory.requests(where)).toEqual([])
  expect(good(await factory.saveRequest(where, { title: "每周报告", text: "写一份报告。" })).id).toBe("request-1")
  for (const [request, says] of [[{ title: " ", text: "x" }, "cannot be used"], [{ title: "A\nB", text: "x" }, "one line"], [{ title: "A", text: " " }, "there are no words"], [{ id: "../x", title: "A", text: "x" }, "small letters"], [{ title: "A", text: "x".repeat(20_001) }, "too long"]] as const) expect(fault(await factory.saveRequest(where, request))).toContain(says)
})

test("blanks are filled in once, and an empty or a strange one is said", async () => {
  const where = await made({ "requests/weekly-report.md": WEEK })
  expect(good(await factory.fillRequest(where, "weekly-report", { project: "{{day}} $& shop", day: "Friday" }))).toBe("Tell me what was finished for {{day}} $& shop by Friday, and what {{day}} $& shop still needs.")
  expect(fault(await factory.fillRequest(where, "weekly-report", { project: "shop" }))).toBe("day is still empty. Say what stands there.")
  expect(fault(await factory.fillRequest(where, "weekly-report", { project: "shop", day: "x", dya: "y" }))).toBe('"weekly-report" has no blank "dya". It has: project, day.')
  expect(fault(await factory.fillRequest(where, "weekly", {}))).toContain("There is: weekly-report.")
  expect(await factory.requests({ ...where, tree: join(where.tree, "nothing") })).toEqual([])
})
