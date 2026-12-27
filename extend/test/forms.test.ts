// What the functions here give, held against the forms of api/operations, so that whoever
// answers an operation can hand it on as it is.

import { afterEach, expect, test } from "bun:test"
import { fault, type Name, operation } from "../../api/operations"
import { keyList } from "../../vault/src/commands"
import * as commands from "../src/commands"
import { own } from "../src/connect/lists"
import { clean as cleanFolders } from "./connect/help"
import { workshop } from "./grow/help"
import { clean, got, means, MIT, skill } from "./plugins/help"
import { end, HOUSE, KEY, owner, session, together } from "./together"

afterEach(async () => { await end(); clean(); cleanFolders() })
const { forms } = commands, me = { by: owner, via: "terminal" } as const, yes = async (): Promise<boolean> => true
/** Null when it fits, after it went through JSON as it does on its way to anybody. */
const wrong = (name: Name, answer: unknown): string | null => { const bad = fault(operation(name).out, JSON.parse(JSON.stringify(answer))); return bad && `${name}: ${bad.at} ${bad.says}` }
const page = (items: unknown[]): object => ({ items, next: null, mark: null })

test("connectors and calls", async () => {
  const at = await together()
  await at.key()
  const found = (await commands.connectFind("known security holes in packages", [own])).data["connectors"] as Parameters<typeof forms.foundConnectors>[0]
  expect(found.length).toBeGreaterThan(0)
  const away = { ...found[0]!, list: "mcp-registry", source: "https://mcp.example.com/mcp" }, hits = forms.foundConnectors([...found, away, { ...away, source: `https://mcp.example.com/${"a".repeat(120)}` }])
  expect(wrong("connectors.find", page(hits))).toBeNull()
  expect(hits.slice(found.length).map(hit => hit.id)).toEqual(["https://mcp.example.com/mcp"])
  await commands.connectAdd(at.whole, { what: "osv", roles: ["planner"], tools: ["check_package"] }, yes, me)
  await commands.connectAdd(at.whole, { what: HOUSE().url!, like: "npm", name: "house", key: "HOUSE_NPM", tools: { get_package: "read" } }, yes, me)
  const all = forms.connectorForms(at.whole)
  expect(wrong("connectors.list", page(all))).toBeNull()
  expect(all).toMatchObject([
    { id: "osv", name: "Known weaknesses (OSV)", from: "daychain", state: "ready", secrets: [], tools: [{ name: "check_package", rule: "read", roles: ["planner"] }] },
    { id: "house", from: "own", state: "ready", about: "Nobody at Daychain has looked at this service.", secrets: ["HOUSE_NPM"], sends: ["What agents write into a call goes to packages.house.example."] },
  ])
  expect(wrong("connectors.get", { connector: all[0], differences: [] })).toBeNull()
  const coder = await session(at.whole, 1)
  expect((await coder.call("tool_call", { name: "house.get_package", args: { name: "plants" } })).text).toContain("plants 1.2.0")
  const calls = at.whole.calls({ limit: 10 }).map(forms.callForm)
  expect(wrong("connectors.calls", page(calls))).toBeNull()
  expect(calls).toMatchObject([{ connector: "house", tool: "get_package", task: "T1", effect: "reads", ok: true }])
})

test("plugins", async () => {
  const at = await together(), source = { address: "https://github.com/garden/tools" }, about = { means: means(got({ "LICENSE": MIT, "skills/plant-names/SKILL.md": skill("plant-names"), "skills/watering/SKILL.md": skill("watering") })) }
  const { offer } = await commands.pluginLook(at.whole, source, about)
  expect(wrong("plugins.look", forms.offerForm(offer))).toBeNull()
  await commands.pluginAdd(at.whole, { source: source, parts: ["plant-names", "watering"] }, yes, me, about)
  const all = await forms.pluginForms(at.whole)
  expect(wrong("plugins.list", page(all))).toBeNull()
  // Two skills of one source are one line.
  expect(all).toMatchObject([{ name: "tools", state: "on", parts: ["skill plant-names", "skill watering"], opened: 0 }])
  // The line goes as a whole, after one yes.
  let asked = 0
  expect((await commands.pluginRemove(at.whole, all[0]!.id, async card => { asked++; return card.title === "Take everything from github.com:garden/tools out?" }, me)).ok).toBe(true)
  expect([asked, await forms.pluginForms(at.whole)]).toEqual([1, []])
  expect(wrong("plugins.find", page([forms.foundPlugin({ list: "somebody", name: "a", title: "A", says: "Helps.", source: source.address, known: ["nobody at Daychain has looked at it"], others: 0 })]))).toBeNull()
})

test("wishes, and the digest that goes back with the yes", async () => {
  const at = await together({ shop: workshop().shop })
  const { wish } = commands.growAdd(at.whole, "Nobody knows how release notes are written here.", owner).data as { wish: { id: string } }
  expect(forms.wishForms(at.whole)).toMatchObject([{ id: wish.id, state: "collecting", times: 1, made: null }])
  const built = await commands.growBuild(at.whole, wish.id, owner), all = forms.wishForms(at.whole)
  expect(wrong("wishes.list", page(all))).toBeNull()
  expect(all[0]!.made).toMatchObject({ kind: "skill", needsYes: true, seen: built.data["seen"] as string })
  await commands.growSettle(at.whole, wish.id, yes, owner)
  const uses = (await at.whole.grow.usage()).map(forms.usageForm)
  expect(uses).toMatchObject([{ by: "factory", offered: 0 }])
  expect(wrong("wishes.usage", page(uses))).toBeNull()
})

test("secrets, to an owner and to somebody who only looks", async () => {
  const at = await together()
  await at.key()
  const see = (role: "owner" | "member" | "viewer") => at.vault.see({ person: role === "owner" ? owner : "person:kim", role }, at.whole.factory).map(forms.secretForm)
  expect(wrong("secrets.list", page(see("owner")))).toBeNull()
  expect(wrong("secrets.list", page(see("member")))).toBeNull()
  expect(see("owner")).toMatchObject([{ name: "HOUSE_NPM", kind: "key", about: "Packages of the house.", of: "factory", whose: null, state: "ready", place: "file", hosts: ["packages.house.example"] }])
  // A viewer is told no kind, as docs/extend.md says.
  expect(see("viewer")).toEqual([{ id: expect.any(String), name: "HOUSE_NPM", about: "Packages of the house.", of: "factory", whose: null, state: "ready" }])
  expect(wrong("secrets.list", page(see("viewer")))).toBeNull()
  expect(JSON.stringify([see("owner"), keyList(at.vault, { person: owner, role: "owner" }, at.whole.factory)])).not.toContain(KEY)
  await commands.connectAdd(at.whole, { what: HOUSE().url!, like: "npm", name: "house", key: "HOUSE_NPM", tools: { get_package: "read" } }, yes, me)
  await (await session(at.whole, 1)).call("tool_call", { name: "house.get_package", args: { name: "plants" } })
  const uses = at.vault.record({ secret: "HOUSE_NPM", limit: 10 }).uses.map(forms.useForm)
  expect(uses[0]).toMatchObject({ by: "connector house", host: "packages.house.example", ok: true })
  expect(wrong("secrets.used", page(uses))).toBeNull()
})
