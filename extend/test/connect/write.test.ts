import { afterEach, expect, test } from "bun:test"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { digest } from "../../../factory/src/files"
import { readYaml } from "../../../factory/src/yaml"
import type { ConnectorEntry, Tried } from "../../contract"
import { catalogue } from "../../src/catalogue"
import { addConnector, entryFrom, removeConnector, withEntry } from "../../src/connect/write"
import { clean, folder, live, raw } from "./help"

afterEach(clean)
const one: ConnectorEntry = { url: "https://mcp.example.com/mcp", "x-daychain": { tools: { list: "read" } } }
const servers = (text: string) => (readYaml(text).value as { mcpServers?: Record<string, unknown> }).mcpServers

test("a new list goes to the end, and the notes of people stay", () => {
  const before = "# My factory\nschemaVersion: \"0.2.0\"\nname: Todo   # the small one\n", after = withEntry(before, "example", one)
  expect(after).toStartWith(before)
  expect(after).toBe(`${before}\nmcpServers:\n  example:\n    url: "https://mcp.example.com/mcp"\n    x-daychain:\n      tools: { list: read }\n`)
  expect(withEntry(after, "example", null).trimEnd()).toBe(before.trimEnd())
})

const FILE = `name: Todo
mcpServers:
    # Asked for by the design team.
    figma:
        url: https://mcp.figma.com/mcp   # theirs
        x-daychain: { tools: { get_metadata: read } }

    linear: { url: "https://mcp.linear.app/mcp" }
# What follows is about money.
budgets:
  day: 5
`
test("only the lines of this one entry are touched", () => {
  const changed = withEntry(FILE, "linear", { url: "https://mcp.linear.app/mcp/readonly" })
  expect(changed).toBe(FILE.replace('    linear: { url: "https://mcp.linear.app/mcp" }', "    linear:\n      url: \"https://mcp.linear.app/mcp/readonly\""))
  const added = withEntry(FILE, "example", one)
  expect(Object.keys(servers(added)!)).toEqual(["figma", "linear", "example"])
  for (const line of FILE.split("\n").filter(Boolean)) expect(added).toContain(line)
  const fewer = withEntry(FILE, "figma", null)
  expect(Object.keys(servers(fewer)!)).toEqual(["linear"])
  expect(fewer).toContain("# What follows is about money.\nbudgets:")
  expect(withEntry(FILE, "nobody", null)).toBe(FILE)
})

test("a list on one line is written out, and with a note in it it is left alone", () => {
  expect(servers(withEntry("mcpServers: {}\nname: x\n", "example", one))).toEqual({ example: one } as never)
  expect(servers(withEntry('mcpServers: { a: { url: "https://a.example" } }\nname: x\n', "example", one))).toEqual({ a: { url: "https://a.example" }, example: one } as never)
  expect(servers(withEntry("mcpServers:\nname: x\n", "example", one))).toEqual({ example: one } as never)
  expect(() => withEntry('mcpServers: { a: { url: "https://a.example" } } # mine\nname: x\n', "example", one)).toThrow("note")
  expect(() => withEntry("mcpServers: [a]\n", "example", one)).toThrow("is not a list of names with settings")
  expect(() => withEntry("name: x\n  bad: y\n", "example", one)).toThrow()
})

test("whatever stands in an entry, it reads back as it was", () => {
  const odd: ConnectorEntry = { url: "https://mcp.example.com/mcp?read_only=true&x=a%20b#c", headers: { "x-a": "yes", "x-b": "007", "x-c": "a: b # c", "x-d": "- 'q\" \\" }, "x-daychain": { tools: { "a.b": "read", "no": "ask", "1": { rule: "ask", roles: ["coder"] }, "null": "goal", "x/y": "auto" }, limits: { dayUsd: 0.5 } } }
  for (const text of ["name: x\n", FILE, "mcpServers: {}\n", "", "mcpServers:\n  a:\n    url: https://a.example"]) expect(servers(withEntry(text, "odd-name_1", odd))!["odd-name_1"]).toEqual(odd as never)
})

function site(): { tree: string; home: string } {
  const root = folder(), tree = join(root, "todo", ".daychain")
  mkdirSync(join(root, "todo", ".git"), { recursive: true }); mkdirSync(tree); mkdirSync(join(root, "home"))
  writeFileSync(join(tree, "factory.yaml"), "name: Todo\n")
  writeFileSync(join(tree, "daychain.lock.json"), `${JSON.stringify({ version: 1, daychain: "0.1.0", sources: [], ejected: [] })}\n`)
  return { tree, home: join(root, "home") }
}
const tried = (...tools: unknown[]): Tried => ({ ok: true, says: [], version: "Example 1.2", speaks: "2026-07-28", tools: live(...tools), signIn: null })

test("adding is a change of two files, with every tool in the lock, and nothing is written yet", async () => {
  const where = site(), change = await addConnector(where, { name: "example", from: null, entry: one, tried: tried(raw("list"), raw("save")) })
  if (!change.ok) throw new Error(change.problems[0]!.what)
  const { files, says } = change.value
  expect(files.map(file => file.path)).toEqual([".daychain/factory.yaml", ".daychain/daychain.lock.json"])
  expect(readFileSync(join(where.tree, "factory.yaml"), "utf8")).toBe("name: Todo\n")
  expect(files[0]!.before).toBe(digest("name: Todo\n"))
  const lock = JSON.parse(String(files[1]!.content))
  expect(lock.connectors).toHaveLength(1)
  expect(lock.connectors[0]).toMatchObject({ name: "example", at: "https://mcp.example.com/mcp", version: "Example 1.2" })
  expect(Object.keys(lock.connectors[0].tools)).toEqual(["list", "save"])
  expect(says[0]).toBe("Connects example. It offers 2 things. Agents may look things up with 1 of them.")
  expect(says[1]).toBe("It sends to mcp.example.com, without a key.")
  // Written, and taken away again: both files are as they were.
  for (const file of files) writeFileSync(join(where.tree, file.path.replace(".daychain/", "")), file.content!)
  const away = await removeConnector(where, "example")
  if (!away.ok) throw new Error(away.problems[0]!.what)
  expect(away.value.files.map(file => String(file.content).trim())).toEqual(["name: Todo", expect.not.stringContaining("connectors")])
  expect((await removeConnector(where, "nobody")).ok).toBe(false)
})

test("only what the service really offers can be added", async () => {
  const where = site(), add = (tools: Record<string, "read">, offered: Tried) => addConnector(where, { name: "example", from: null, entry: { ...one, "x-daychain": { tools } }, tried: offered })
  expect(await add({ other: "read" }, tried(raw("list")))).toMatchObject({ ok: false, problems: [{ what: 'there is no "other" at example', fix: "It offers: list." }] })
  expect(await add({ list: "read" }, tried(raw("list", { inputSchema: 3 })))).toMatchObject({ ok: false })
  expect(await add({ list: "read" }, { ...tried(raw("list")), ok: false })).toMatchObject({ ok: false, problems: [{ what: "example has not answered yet" }] })
  expect(await addConnector({ ...where, tree: join(where.home, "nothing") }, { name: "example", from: null, entry: one, tried: tried(raw("list")) })).toMatchObject({ ok: false, problems: [{ what: "there is no factory here yet" }] })
})

test("an entry of the list says where it is from", async () => {
  const from = catalogue.find(entry => entry.name === "osv")!, entry = entryFrom(from)
  if (!entry.ok) throw new Error()
  const change = await addConnector(site(), { name: "osv", from, entry: entry.value, tried: tried(raw("check_package"), raw("check_packages"), raw("get_weakness")) })
  if (!change.ok) throw new Error(change.problems[0]!.what)
  expect(change.value.files[0]!.content).toContain("from: osv")
  expect(change.value.says[0]).toBe("Connects Known weaknesses (OSV). It offers 3 things. Agents may look things up with 3 of them.")
})
