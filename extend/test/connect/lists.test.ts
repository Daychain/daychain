import { expect, test } from "bun:test"
import type { ExtendModule } from "../../contract"
import * as extend from "../../src"
import { own, registry, searchCatalogue } from "../../src/connect/lists"

test("words of people find the right entry", () => {
  const first = (words: string) => searchCatalogue(words)[0]?.name
  for (const [words, name] of Object.entries({ github: "github", "pull requests": "github", jira: "atlassian", confluence: "atlassian", errors: "sentry", vulnerability: "osv", "npm package": "npm", figma: "figma", prometheus: "grafana", payments: "stripe", "merge requests": "gitlab", azure: "microsoft-learn", "aws docs": "aws-knowledge", postgres: "neon", "web search": "exa", Notion: "notion", deployment: "vercel" })) expect(`${words}: ${first(words)}`).toBe(`${words}: ${name}`)
  expect(first("zzzz")).toBeUndefined()
  expect(searchCatalogue("").length).toBeGreaterThan(15)
})

test("our own list says whether something was tried", async () => {
  const found = await own.search("docs", 3)
  expect(found.length).toBe(3)
  for (const one of found) expect(one.known.join()).toMatch(/tried on \d{4}-\d\d-\d\d|not tried yet/)
})

const server = (name: string, more: object = {}, meta: object = {}) => ({ server: { name, title: "Linear", description: "Issues.\u{200b}", version: "1", ...more }, _meta: { "io.modelcontextprotocol.registry/official": { status: "active", ...meta } } })
const remote = (url: string) => ({ remotes: [{ type: "streamable-http", url }] })

test("a hit in the registry is the word of a stranger, and what can be tried comes first", async () => {
  let asked: Request | null = null
  const list = registry(async request => { asked = request; return Response.json({ servers: [
    server("io.github.somebody/linear-helper", { packages: [{ registryType: "npm" }] }), server("app.linear/linear", remote("https://mcp.linear.app/mcp")), server("com.old/linear", remote("https://old.example.com/mcp"), { status: "deprecated" }),
    server("com.gone/linear", remote("https://gone.example.com"), { status: "deleted" }), server("com.other/own", { title: "Else", ...remote("http://plain.example.com/mcp") }), server("com.fill/in", { title: "Fill", ...remote("https://{tenant}.example.com/mcp") }), { nonsense: true }, null,
  ].filter(Boolean) }) })
  const found = await list.search("linear", 10)
  expect(new URL(asked!.url).searchParams.get("search")).toBe("linear")
  expect(asked!.headers.get("authorization")).toBeNull()
  expect(found.map(one => one.source)).toEqual(["https://mcp.linear.app/mcp", "https://old.example.com/mcp", "io.github.somebody/linear-helper", "com.other/own", "com.fill/in"])
  expect(found[0]).toMatchObject({ list: "mcp-registry", title: "Linear", says: "Issues.\\u{200b}", others: 2, known: ["nobody at Daychain has looked at it", "published by whoever owns linear.app", "a server at mcp.linear.app"] })
  expect(found[1]!.known).toContain("its maker says that it should not be used any more")
  expect(found[2]!.known[1]).toBe("published by the GitHub account somebody")
  expect(found[2]!.known[2]).toContain("which Daychain does not run")
})

test("a registry that is broken says so and nothing more", async () => {
  await expect(registry(async () => new Response("no", { status: 500 })).search("x", 5)).rejects.toThrow("did not answer")
  await expect(registry(async () => new Response("<html>")).search("x", 5)).rejects.toThrow()
  expect(await registry(async () => Response.json({ servers: "none" })).search("x", 5)).toEqual([])
  let sent = 0
  const endless = new ReadableStream({ pull(out) { sent += 65_536; out.enqueue(new Uint8Array(65_536)) } })
  await expect(registry(async () => new Response(endless)).search("x", 5)).rejects.toThrow("sent too much")
  expect(sent).toBeLessThan(10 * 1024 * 1024)
})

test("the registry is only there when the owner has turned it on", () => {
  expect(extend.lists({ folder: "/nowhere", on: [] }).map(list => list.id)).toEqual(["daychain", "collections"])
  expect(extend.lists({ folder: "/nowhere", on: ["mcp-registry"] }).map(list => list.id)).toEqual(["daychain", "collections", "mcp-registry"])
})

test("the module holds everything that the contract promises for connectors", () => {
  const ours: Pick<ExtendModule, "catalogue" | "lists" | "tryConnector" | "signInFor" | "addConnector" | "removeConnector" | "differences" | "allowed" | "uses" | "openConnectors"> = extend
  for (const part of Object.values(ours)) expect(part).toBeDefined()
})
