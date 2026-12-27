// One goal shown to somebody without a sign-in: what they see, what they never see, and how it ends.

import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import type { Output } from "../../api/contract"
import { asFile, shown } from "../src/shares/page"
import { factory, type Factory, T0 } from "./door.harness"

const DAY = 24 * 3_600_000, KEY = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"
const picture = {
  words: "", mark: "e_1", goal: {
    id: "G12", project: "shop", title: `Search <script>alert(1)</script>`, text: `Customers can search.\nMail ben@example.com or use ${KEY}.\u202e`, state: "done_with_exceptions", reason: "Anna spent $400.", budget: 400, spent: 398.5,
    tasks: { all: 1, done: 1 }, questions: 0, by: { kind: "person", id: "anna", name: "Anna", for: null, through: "app" }, version: "v1", created: T0, updated: T0,
  },
  contract: { goal: "G12", version: 1, digest: "d", frozen: T0, assertions: [["A", "List", "It lists plants."], ["B", "Sort", ""], ["C", "Fast", ""]].map(([id, title, behaviour]) => ({ id, title, behaviour, surface: "web", requires: [] })) },
  tasks: [{ id: "T1", title: "src/secret/file.ts" }], questions: [], findings: [], validation: { id: "V1", verdicts: [{ assertion: "A", result: "pass", observed: "", proof: [] }, { assertion: "B", result: "fail", observed: "", proof: [] }] },
} as unknown as Output<"goals.get">

let f: Factory
beforeEach(async () => { f = await factory({ work: { goal: async (project, goal) => (project === "shop" && goal === "G12" ? picture : null) } }) })
afterEach(() => f.stop())

const code = async (work: Promise<unknown>): Promise<string> => { try { await work; return "done" } catch (error) { return (error as { code?: string }).code ?? String(error) } }
const create = (input: object, as = "olive") => f.call("shares.create", { project: "shop", goal: "G12", ...input }, as)
/** What the script of the page does with the link. */
async function open(link: string, body: object = {}) {
  const { pathname, hash } = new URL(link), abort = new AbortController()
  const res = await fetch(`${f.url}${pathname}/open`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret: hash.slice(1), ...body }), signal: abort.signal })
  const reader = res.body!.getReader(), text = new TextDecoder()
  const line = async (): Promise<any> => { const { done, value } = (await Promise.race([reader.read(), Bun.sleep(2000).then(() => { throw new Error("Nothing came.") })])) as { done: boolean; value?: Uint8Array }; return done ? null : JSON.parse(text.decode(value).trim()) }
  return { status: res.status, line, close: () => abort.abort() }
}

test("somebody outside sees the goal, what was agreed and what works, and nothing of the factory", () => {
  const page = shown(picture, T0 + DAY), file = asFile(page)
  expect(page.agreed).toEqual([{ what: "List: It lists plants.", result: "works" }, { what: "Sort", result: "does not work" }, { what: "Fast", result: "not proven" }])
  expect(page.asked).toBe("Customers can search.\nMail [address removed] or use [key removed].")
  for (const hidden of [KEY, "ben@", "Anna", "400", "398", "src/", "\u202e", "G12", "shop"]) expect([hidden, file.includes(hidden)]).toEqual([hidden, false])
  expect(file).toContain("Search &#60;script&#62;alert(1)&#60;/script&#62;")
  expect(/<script|<img|<link|src=|href=|https?:/i.test(file)).toBe(false)
})

test("a file stands alone, only for this user on the disk, and is gone from the list when its time is over", async () => {
  const made = await create({ days: 2 })
  expect(made.data).toMatchObject({ link: null, ends: T0 + 2 * DAY })
  expect(made.file).toMatchObject({ got: "file", type: "text/html; charset=utf-8", fields: made.data })
  const text = await new Response(made.file.body).text(), path = join(f.home, "shares", `${made.data.id}.html`)
  expect([text, made.file.bytes]).toEqual([readFileSync(path, "utf8"), statSync(path).size])
  expect([(statSync(path).mode & 0o777), statSync(join(f.home, "shares")).mode & 0o777]).toEqual([0o600, 0o700])
  expect(text).toContain("Meant to be used until 2026-01-17.")
  expect((await f.call("shares.list", {}, "vic")).items).toEqual([{ id: made.data.id, goal: "G12", by: "Olive", ends: T0 + 2 * DAY, opened: 0 }])
  expect(f.shares.file(made.data.id)!.name).toBe("G12.html")
  f.clock.at = T0 + 2 * DAY
  f.shares.tick()
  expect([(await f.call("shares.list", {}, "vic")).items, f.shares.file(made.data.id), readdirSync(join(f.home, "shares"))]).toEqual([[], null, []])
})

test("a page needs an address, opens with its secret alone, and closes when somebody ends it", async () => {
  expect(await code(create({ form: "page" }))).toBe("not-now")
  expect((await f.own["shares.create"]!.would!({ project: "shop", goal: "G12", form: "page", days: 7 }, {} as never)).possible).toBe(false)
  f.settings.address = "https://factory.example.com"
  const made = await create({ form: "page" }), { link, id } = made.data
  expect([made.once, link.startsWith(`https://factory.example.com/shared/${id}#`)]).toEqual([["link"], true])
  expect(JSON.stringify(f.store.sql.all("SELECT * FROM share"))).not.toContain(link.split("#")[1])

  // The page itself knows nothing. It is the same for every id, so it tells nobody whether there is something.
  const page = async (path: string) => { const res = await fetch(f.url + path); return [res.status, await res.text(), res.headers.get("content-security-policy")] as const }
  const [status, html, policy] = await page(`/shared/${id}`)
  expect([status, html.includes("Search"), html === (await page("/shared/sh_aaaaaaaaaa"))[1]]).toEqual([200, false, true])
  expect(policy).toContain("script-src 'self'")
  expect(policy).not.toContain("unsafe")
  expect([(await page("/shared/page.js"))[0], (await page("/shared/../api/me"))[0], (await page("/shared/other"))[0]]).toEqual([200, 401, 404])

  const one = await open(link)
  expect((await one.line()).goal).toMatchObject({ title: "Search <script>alert(1)</script>", state: "It is done, except for what stands below as not working." })
  const back = await open(link, { again: true })
  await back.line()
  expect((await f.call("shares.list", {}, "olive")).items[0].opened).toBe(1)
  for (const wrong of [link.replace(/.$/, link.endsWith("A") ? "B" : "A"), link.split("#")[0]!, `https://x/shared/sh_aaaaaaaaaa#x`]) expect((await open(wrong)).status).toBe(410)

  expect(await code(f.call("shares.end", { id }, "mel"))).toBe("role")
  const began = performance.now()
  await f.call("shares.end", { id }, "olive")
  expect([await one.line(), await back.line(), await one.line()]).toEqual([{ over: true }, { over: true }, null])
  expect(performance.now() - began).toBeLessThan(1000)
  expect((await open(link)).status).toBe(410)
  // Nothing of it is on the private door, and nothing of a sign-in is needed or used.
  expect((await f.door("GET", `/shared/${id}`, { as: "olive" })).status).toBe(404)
})

test("a page closes at its date and with the person who showed it", async () => {
  f.settings.address = "https://factory.example.com"
  const dated = (await create({ form: "page", days: 1 })).data.link, first = await open(dated)
  await first.line()
  f.clock.at = T0 + DAY
  f.shares.tick()
  expect(await first.line()).toEqual({ over: true })
  expect((await open(dated)).status).toBe(410)

  const otto = f.person("Otto", "owner")
  f.tokens["otto"] = otto.token
  const theirs = await open((await create({ form: "page" }, "otto")).data.link)
  await theirs.line()
  await f.call("people.remove", { person: "otto" }, "olive")
  expect(await theirs.line()).toEqual({ over: true })
})

test("only an owner shows something outside, and only a goal that is there", async () => {
  expect(await code(create({}, "mel"))).toBe("role")
  expect(await code(create({ goal: "G404" }))).toBe("not-found")
  const would = await f.own["shares.create"]!.would!({ project: "shop", goal: "G12", form: "file", days: 7 }, {} as never)
  expect(would.would[1]).toBe("Whoever has the file can keep it. Nobody can take it back.")
  expect(existsSync(join(f.home, "shares"))).toBe(false)
  delete f.options.work!.goal
  expect(await code(create({}))).toBe("not-found")
})
