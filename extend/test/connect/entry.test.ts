import { expect, test } from "bun:test"
import type { ConnectorEntry, ConnectorExtras } from "../../contract"
import { catalogue, entryOf } from "../../src/catalogue"
import { MAKERS } from "../../../factory/src/roles"
import { LIMITS, readEntry } from "../../src/connect/entry"
import { own } from "../../src/connect/own"
import { entryFrom } from "../../src/connect/write"
import * as settings from "../../settings"

const digest = `sha256:${"a".repeat(64)}`, put = { header: "authorization", before: "Bearer " }
const entry = (extras: ConnectorExtras | Record<string, unknown> = {}, more: Record<string, unknown> = {}): ConnectorEntry => ({ url: "https://mcp.example.com/mcp", ...more, "x-daychain": extras as ConnectorExtras })
const faults = (given: ConnectorEntry | Record<string, unknown>, name = "example") => readEntry(name, given).faults.map(({ at, what }) => `${at.join(".")}: ${what}`)

test("an entry with little in it gets the values Daychain starts with", () => {
  const { connector, faults: wrong } = readEntry("example", entry({ tools: { list: "read" } }))
  expect(wrong).toEqual([])
  expect(connector).toEqual({ name: "example", from: null, url: "https://mcp.example.com/mcp", headers: {}, image: null, key: null, tools: { list: { rule: "read", roles: MAKERS } }, hosts: ["mcp.example.com"], limits: LIMITS, pin: null })
})

test("a tool can have fewer roles than its connector, and never more", () => {
  const { connector } = readEntry("example", entry({ roles: ["planner", "coder"], tools: { a: { rule: "ask", roles: ["planner", "senior"] }, b: "read" } }))
  expect(connector!.tools).toEqual({ a: { rule: "ask", roles: ["planner"] }, b: { rule: "read", roles: ["planner", "coder"] } })
  expect(faults(entry({ roles: ["planner"], tools: { a: { rule: "ask", roles: ["coder"] } } }))).toEqual(["x-daychain.tools.a.roles: leaves nobody who may use it"])
})

test("a program on this machine is refused", () => {
  expect(faults({ command: "npx", args: ["-y", "some-server"], env: { A: "b" } })).toEqual(["command: a program would run on this machine, with everything it can reach"])
})

test("a key in a file is refused wherever it stands", () => {
  const key = ["ghp", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("_")
  for (const bad of [entry({}, { url: `https://mcp.example.com/mcp?key=${key}` }), entry({}, { url: "https://owner:word@mcp.example.com/" }), entry({}, { headers: { Authorization: "Bearer abc" } }), entry({}, { headers: { "x-api-key": "abcdefgh12345678" } }), entry({ key: { secret: key, put } })]) {
    const found = faults(bad)
    expect(found).toHaveLength(1)
    expect(found[0]).not.toContain(key)
  }
})

test("everything else that is wrong is said at its place", () => {
  expect(faults(entry({ hosts: ["*.example.com", "https://a.example.com", "ok.example.com"] }))).toHaveLength(2)
  expect(faults(entry({ image: { name: "ghcr.io/a/b:latest", command: [] } }))[0]).toStartWith("x-daychain.image.name: does not name the exact image")
  expect(faults(entry({ image: { name: `ghcr.io/a/b@${digest}`, command: [], base: { env: "URL", url: "https://else.example.com" } } }))[0]).toContain("may not reach")
  expect(faults(entry({ key: { secret: "S" } }))).toEqual(["x-daychain.key.put: says not where the key goes"])
  expect(faults(entry({ key: { secret: "S", how: "handed" } }))[0]).toContain("only handed to a program")
  // Its name is the one of a setting that leads the program, or the command that starts it, somewhere else.
  for (const secret of ["HTTPS_PROXY", "http_proxy", "ALL_PROXY", "no_proxy", "HOME", "TMPDIR", "PATH", "DOCKER_HOST", "LD_PRELOAD", "NODE_OPTIONS", "SSL_CERT_FILE"]) expect(faults(entry({ image: { name: `ghcr.io/a/b@${digest}`, command: [] }, key: { secret, how: "handed" } }))).toEqual([`x-daychain.key.secret: is the name of a setting that steers programs`])
  expect(faults(entry({ image: { name: `ghcr.io/a/b@${digest}`, command: [], base: { env: "HTTPS_PROXY", url: "https://mcp.example.com" } } }))).toEqual(["x-daychain.image.base.env: is the name of a setting that steers programs"])
  expect(faults(entry({ image: { name: `ghcr.io/a/b@${digest}`, command: [] }, key: { secret: "S", put } }))[0]).toStartWith("x-daychain.image.base")
  expect(faults(entry({ tools: { a: "write" }, limits: { seconds: 0, speed: 3 } }))).toHaveLength(3)
  expect(faults(entry({ rolls: [] }, { type: "http" }))).toHaveLength(2)
  expect(faults({ url: "file:///etc/passwd" })).toEqual(["url: is not a web address"])
  expect(faults(entry(), "a b")).toHaveLength(1)
  for (const nonsense of [{}, { url: 3 }, { url: "https://a.example", "x-daychain": [] }, entry({ tools: ["a"] }), entry({ hosts: "a" }), entry({ roles: ["boss"] }), entry({ image: null }), entry({ headers: 3 })]) expect(faults(nonsense as never).length).toBeGreaterThan(0)
})

test("judges read no words of strangers, and the user tester sees only the product", () => {
  expect(faults(entry({ roles: ["reviewer"], tools: { list: "read" } }))[0]).toContain("so reviewer may not read them")
  expect(faults(entry({ roles: ["user_tester"], tools: { list: "read" } }))[0]).toContain("sees only the product")
  // The makers of this documentation write it themselves, and that is known by its address.
  expect(faults({ url: "https://learn.microsoft.com/api/mcp", "x-daychain": { roles: ["reviewer"], tools: { microsoft_docs_search: "read" } } })).toEqual([])
  // Writing the name of a trusted service on another address does not help.
  expect(faults(entry({ from: "microsoft-learn", roles: ["reviewer"], tools: { microsoft_docs_search: "read" } }))).toHaveLength(1)
})

test("what is known to be heavy always asks, also when the file leaves out where it is from", () => {
  const github = { url: "https://api.githubcopilot.com/mcp/" }
  expect(faults({ ...github, "x-daychain": { tools: { merge_pull_request: "auto" } } })[0]).toContain("asks every time")
  expect(faults({ ...github, "x-daychain": { tools: { create_branch: "read" } } })[0]).toContain("not only reading")
  expect(faults({ ...github, "x-daychain": { tools: { merge_pull_request: "ask", create_branch: "auto" } } })).toEqual([])
  expect(faults({ ...github, "x-daychain": { from: "osv", tools: { merge_pull_request: "goal" } } })).toHaveLength(1)
})

test("the limits are those of the settings", () => {
  const standard = Object.fromEntries(Object.keys(LIMITS).map(key => [key, settings.settings.find(one => one.key === `connectors/<connector>/limits.${key}`)?.standard]))
  expect(standard as unknown).toEqual(LIMITS)
})

// ── Daychain's own list ──

const ROLES = ["planner", "coder"], filled = (one: (typeof catalogue)[number]) => Object.fromEntries(one.asks.map(({ name, example }) => [name, example]))
test("there are at least fifteen entries, each with its own name", () => {
  expect(catalogue.length).toBeGreaterThanOrEqual(15)
  expect(new Set(catalogue.map(one => one.name)).size).toBe(catalogue.length)
})
for (const one of catalogue) test(`the entry ${one.name} is complete and gives a connector without a fault`, () => {
  expect(Object.keys(one).sort()).toEqual(["asks", "changes", "kind", "licence", "mind", "name", "reads", "signIn", "sources", "start", "strangers", "title", "tools", "tried", "use", "words"])
  expect(one.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  for (const text of [one.title, one.use, one.reads, one.changes, ...one.words, ...one.mind]) { expect(text.trim()).toBe(text); expect(text.length).toBeGreaterThan(1); expect(text.length).toBeLessThan(300) }
  for (const text of [one.use, one.reads, one.changes, ...one.mind]) expect(text).toEndWith(".")
  expect(one.sources.length).toBeGreaterThan(0)
  for (const source of one.sources) expect(new URL(source).protocol).toBe("https:")
  expect(one.start.image !== undefined).toBe(one.kind === "image")
  expect(one.kind === "own").toBe(one.name in own)
  for (const [name, tool] of Object.entries(one.tools)) {
    expect(name).toMatch(/^[A-Za-z0-9_-]{1,100}$/)
    expect(["read", "change"]).toContain(tool.effect)
    expect(tool.does).not.toEndWith(".")
    // Only what reads is on by itself, and what is heavy is a change.
    if (tool.on) expect(tool).toMatchObject({ effect: "read", heavy: false })
    if (tool.heavy) expect(tool.effect).toBe("change")
  }
  const from = entryFrom(one, filled(one))
  if (!from.ok) throw new Error(from.problems[0]!.what)
  const { connector, faults: wrong } = readEntry(one.name, from.value)
  expect(wrong).toEqual([])
  expect(entryOf(connector!)?.name).toBe(one.name)
  expect(JSON.stringify(from.value)).not.toMatch(/\{[a-z]+\}/)
  expect(Object.keys(connector!.tools).sort()).toEqual(Object.entries(one.tools).filter(([, tool]) => tool.on).map(([name]) => name).sort())
  // Everything that changes something can be turned on, as a question.
  const all = { ...from.value, "x-daychain": { ...from.value["x-daychain"], roles: ROLES, tools: Object.fromEntries(Object.keys(one.tools).map(name => [name, "ask"])) } }
  expect(readEntry(one.name, all as ConnectorEntry).faults).toEqual([])
  if (one.signIn.kind === "key") { expect(connector!.key).toMatchObject({ secret: one.signIn.suggest, how: "door", put: one.signIn.put }); expect(new URL(one.signIn.check.url.replace(/\{[^}]*\}/g, "x")).protocol).toBe("https:") }
})
test("an entry asks for what it does not know", () => {
  const gitlab = catalogue.find(one => one.name === "gitlab")!, without = entryFrom(gitlab)
  expect(without.ok).toBe(false)
  expect(entryFrom(gitlab, { host: "git.house.example" })).toMatchObject({ ok: true, value: { url: "https://git.house.example/api/v4/mcp" } })
})
