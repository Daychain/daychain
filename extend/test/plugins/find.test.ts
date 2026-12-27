// The lists to search in, the card, and what the readers and the other builders agree on.

import { afterAll, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { placeOf } from "../../plugins/address"
import { offerCard } from "../../plugins/card"
import list from "../../plugins/collections.json"
import { collections, deepseek } from "../../plugins/lists"
import { look } from "../../plugins/look"
import proof from "../../plugins/tools/proof.json"
import { readEntry } from "../../src/connect/entry"
import { clean, folder, got, means, MIT, partOf, skill, value } from "./help"

afterAll(clean)
const NOWHERE = { tree: "/nowhere", home: "/nowhere" }

describe("collections", () => {
  test("finds a skill by a part of its name and gives an address that look() reads", async () => {
    const [first] = await collections.search("debugging", 5)
    expect(first).toMatchObject({ list: "collections", known: expect.arrayContaining([expect.stringContaining("licence")]) })
    expect(placeOf({ address: first!.source })).toMatchObject({ kind: "git", ref: expect.stringMatching(/^[0-9a-f]{40}$/) })
    expect(await collections.search("nothing-has-this-name", 5)).toEqual([])
  })
  test("every entry has a commit, a licence that allows a copy, and names", () => { for (const item of list.collections) { expect(item.ref).toMatch(/^[0-9a-f]{40}$/); expect(item.licence).not.toMatch(/reserved/); expect(item.skills.length).toBeGreaterThan(0) } })
})

describe("the list for DeepSeek Harness", () => {
  const row = (o: string, s: string, d: string, f: string[] = []) => ({ s, o, n: s, d, f, t: [], u: "2026-12-20", r: { npmPackage: "x" } })
  const rows = [row("a", "git-looks", "A theme for git."), row("b", "git-tools", "Seven skills for git."), row("c", "git-tools", "Another one."), row("d/../e", "bad", "git"), "nonsense"]
  test("is fetched whole, without the words of the search, once a day, and what can be used comes first", async () => {
    const asked: string[] = [], dir = folder(); let now = 1_800_000_000_000
    const send = async (request: Request): Promise<Response> => { asked.push(request.url); return Response.json(rows) }, from = deepseek(dir, send, () => now)
    const hits = await from.search("git", 10)
    expect(hits.map(hit => hit.name)).toEqual(["b/git-tools", "a/git-looks", "c/git-tools"])
    expect(hits[0]).toMatchObject({ source: "github.com:b/git-tools", others: 1, known: ["nobody at Daychain has looked at it", "published by the GitHub account b", expect.stringContaining("may be usable")] })
    await from.search("theme", 10)
    expect(asked).toEqual(["https://api.dsh-plugin.org/plugins.en.json"])
    expect(existsSync(join(dir, "dsh-plugins.json"))).toBe(true)
    now += 2 * 24 * 60 * 60_000
    // Without an answer the list of yesterday still helps.
    expect((await deepseek(dir, async () => { throw new Error("offline") }, () => now + 2 * 24 * 60 * 60_000).search("theme", 10)).map(hit => hit.name)).toEqual(["a/git-looks"])
    expect(deepseek(folder(), async () => new Response("", { status: 503 })).search("x", 1)).rejects.toThrow("did not answer")
  })
})

test("a connector out of a plugin is one that Daychain reads", async () => {
  const offer = value(await look({ address: "acme/tools" }, NOWHERE, { means: means(got({ LICENSE: MIT, ".mcp.json": JSON.stringify({ mcpServers: { plain: { url: "https://mcp.acme.dev/mcp" }, keyed: { url: "https://mcp.acme.dev/mcp", headers: { "X-Key": "${ACME_KEY}" } }, boxed: { command: "docker", args: ["run", `ghcr.io/acme/x@sha256:${"d".repeat(64)}`] } } }) })) }))
  expect(readEntry("plain", partOf(offer, "connector", "plain").entry).faults).toEqual([])
  expect(readEntry("keyed", partOf(offer, "connector", "keyed").entry).faults).toEqual([])
  // A program has to say which address it talks to, and no plugin does. The owner names it when it is tried.
  expect(readEntry("boxed", partOf(offer, "connector", "boxed").entry).faults.map(item => item.what).join(" ")).toMatch(/url|address|host/)
})

test("the card says what comes, what stays out and who gets something, and marks the words of strangers", async () => {
  const offer = value(await look({ address: "acme/tools" }, NOWHERE, { secrets: ["ACME_KEY"], means: means(got({ LICENSE: MIT, ".claude-plugin/plugin.json": '{"name":"tools","hooks":{"Stop":[]}}', "skills/one/SKILL.md": skill("one"), ".mcp.json": '{"acme":{"url":"https://mcp.acme.dev/mcp","headers":{"Authorization":"Bearer ${ACME_KEY}"}}}' })) })), card = offerCard(offer)
  expect(card.title).toBe('Add "tools" by "acme"?')
  expect(card.says).toEqual([
    `This is a plugin for Claude Code or a program that uses its form, from github.com:acme/tools, at commit ${"a".repeat(12)}.`, "You get 1 skill: one. Agents who make things may read it. Whoever judges the work gets none of it.",
    "It has a server that can become a connector: acme. You try each one first and choose what agents may do with it.", "If you add a server, questions of your agents go to mcp.acme.dev.", "A key for mcp.acme.dev is needed, called ACME_KEY. One with this name is in your vault.",
  ])
  expect(card.shows[0]).toEqual({ label: "skill one", text: "Helps with one.", strange: true })
  expect(card.shows.at(-1)!.text).toStartWith("hooks (Stop): ")
  expect(card.mind.at(-2)).toBe("Licence MIT. You may use and change it. Its licence comes along with it.")
  expect(offerCard({ ...offer, parts: [], holds: [] }).answers).toEqual([{ key: "no", label: "Close" }])
})

test("the proof covers five harnesses, and nothing real broke a factory or reached a judge", () => {
  expect(new Set(proof.map(item => item.harness)).size).toBeGreaterThanOrEqual(5)
  for (const item of proof) expect([item.at, item.added]).toEqual([item.at, expect.stringMatching(/^(nothing to add|all makers, no judge, no new question, no error)$/)])
})

test("an address without protection and a folder outside the repository are refused, with that reason", () => {
  expect(placeOf({ address: "http://github.com/acme/x" })).toMatchObject({ what: "this address is not protected" })
  for (const path of ["../y", "a/../../y"]) expect(placeOf({ address: "acme/x", path })).toMatchObject({ what: "the folder leaves the repository" })
})
