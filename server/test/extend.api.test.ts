// Connectors, packages, wishes and secrets as other programs reach them: the real api/ in front of the real service, with a real vault, real files of a
// factory and a service to connect that stands on this computer. Everything that lets agents do more waits for a person here, whoever asks.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createApi } from "../../api/src/index"
import { isName, type Name, operation } from "../../api/operations"
import { registry } from "../../extend/bin/stage"
import { settings, settingOf } from "../../extend/settings"
import { DOOR_HOST } from "../../shell/connect/contract/client-contract"
import { removeTempDirs } from "./helpers"
import { answers, type Harness, harness, sayYes, until } from "./service.harness"

const KEY = "made-up-key-4711"
let it: Harness, house: ReturnType<typeof registry>, project = "", owner = "", member = "", viewer = "", door = ""
type Said = { status: number; body: any }
async function ask(method: "GET" | "POST", path: string, o: { as?: string; body?: object } = {}): Promise<Said> {
  const answer = await fetch(`http://${DOOR_HOST}/api/v1${path}`, { unix: door, method, headers: { ...((o.as ?? owner) && { authorization: `Bearer ${o.as ?? owner}` }), ...(method === "POST" && { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }) }, ...(method === "POST" && { body: JSON.stringify(o.body ?? {}) }) } as RequestInit), text = await answer.text()
  return { status: answer.status, body: text.startsWith("{") ? JSON.parse(text) : text }
}
/** Calls an operation by its name. What stands in its path is taken out of the input. */
async function call(name: Name, input: Record<string, unknown> = {}, as = owner): Promise<Said> {
  const { method, path } = operation(name).http!, rest: Record<string, unknown> = { project, ...input }
  const where = path.replace(/\{(\w+)\}/g, (_, part: string) => { const value = String(rest[part]); delete rest[part]; return encodeURIComponent(value) })
  return method === "GET" ? ask("GET", `${where}?${new URLSearchParams(Object.entries(rest).flatMap(([key, value]) => (Array.isArray(value) ? value : [value]).map(one => [key, String(one)] as [string, string])))}`, { as }) : ask("POST", where, { as, body: rest })
}
const good = async (name: Name, input: Record<string, unknown> = {}, as = owner): Promise<any> => { const said = await call(name, input, as); if (said.status !== 200) throw new Error(`${name}: ${said.status} ${JSON.stringify(said.body)}`); return said.body }
/** A call that waits for a person: nothing is done before their word, and it is done after. */
async function yes(name: Name, input: Record<string, unknown> = {}): Promise<any> {
  const said = await call(name, input)
  if (said.status !== 202) throw new Error(`${name} did not ask: ${said.status} ${JSON.stringify(said.body)}`)
  await sayYes((method, path, o) => ask(method, path, o), { error: `daychain confirm ${said.body.code}` })
  return said.body
}

beforeAll(async () => {
  house = registry(KEY)
  it = harness({ port: null, createApi, settings: { name: "Garden shop", demo: false, inside: [house.url] } })
  await it.service.up
  door = it.service.settings.now().door!
  const { book } = it.service.people, me = book.firstOwner("Olive").person.id
  owner = book.addDevice(me, { name: "Laptop", surface: "desktop", way: "here", login: null }, null).token
  for (const [name, role] of [["Mel", "member"], ["Vic", "viewer"]] as const) {
    const { code } = book.makeInvite({ person: name, role }, { person: me, device: it.service.people.byToken(owner)!.signIn }, null), { body } = await ask("POST", "/join", { as: "", body: { code, name: `${name}'s laptop` } })
    if (role === "member") member = body.token; else viewer = body.token
  }
  const made = await ask("POST", "/projects", { body: { name: "Garden shop", starter: "web" } }), job = (made.body.job ?? made.body).id
  project = (await until(async () => { const { body } = await ask("GET", `/jobs/${job}`); return body.state === "running" ? null : body }, `The project ${JSON.stringify(made)}`)).result.project
  const { digest } = await good("projects.setup", answers(project))
  await yes("approvals.give", { seen: digest })
}, 60_000)
afterAll(async () => { await it.service.stop(); await house.stop(); removeTempDirs() })

test("a value comes in through the private door from an owner, and nobody is ever told it", async () => {
  expect((await call("secrets.set", { name: "HOUSE", value: KEY, hosts: ["127.0.0.1"], about: "Packages" }, member)).body.code).toBe("role")
  expect(await good("secrets.set", { name: "HOUSE", value: KEY, hosts: ["127.0.0.1"], about: "Packages" })).toMatchObject({ name: "HOUSE", state: "ready", hosts: ["127.0.0.1"] })
  for (const as of [owner, member, viewer]) expect(JSON.stringify((await call("secrets.list", {}, as)).body)).not.toContain(KEY)
  // Whoever only looks learns that there is one and what for, and neither its kind nor where it goes.
  const [seen] = (await good("secrets.list", {}, viewer)).items
  expect([seen.name, seen.about, seen.hosts, seen.kind]).toEqual(["HOUSE", "Packages", undefined, undefined])
  expect((await call("secrets.used", { name: "HOUSE" }, viewer)).body.code).toBe("role")
})

test("a service is looked at, connected with a yes, given to one role more, paused, switched on, limited and taken away", async () => {
  const from = { connector: `${house.url}/npm`, like: "npm", name: "house", secret: "HOUSE" }
  expect((await call("connectors.look", from, member)).body.code).toBe("role")
  const look = await good("connectors.look", from)
  expect(look.connector.tools.map(({ name, rule }: any) => [name, rule])).toContainEqual(["get_package", "read"])
  expect((await good("connectors.list", {}, viewer)).items).toEqual([])
  await yes("connectors.add", { ...from, tools: { get_package: "read" }, roles: ["coder"] })
  expect((await good("connectors.get", { connector: "house" }, viewer)).connector).toMatchObject({ id: "house", secrets: ["HOUSE"], tools: [{ name: "get_package", rule: "read", roles: ["coder"] }] })
  // Another role gets it: that is more, so it is asked. Less is done at once.
  await yes("connectors.allow", { connector: "house", tool: "get_package", rule: "read", roles: ["coder", "planner"] })
  expect((await good("connectors.allow", { connector: "house", tool: "get_package", rule: "read", roles: ["planner"] })).tools).toMatchObject([{ roles: ["planner"] }])
  expect((await good("connectors.change", { connector: "house", on: false })).state).toBe("paused")
  await yes("connectors.change", { connector: "house", on: true })
  expect((await good("connectors.get", { connector: "house" })).connector.state).not.toBe("paused")
  expect((await call("connectors.change", { connector: "house" })).status).toBe(400)
  await good("connectors.change", { connector: "house", limits: { callsPerDay: 3 } })
  await yes("connectors.change", { connector: "house", limits: { callsPerDay: 900 } })
  expect((await good("connectors.test", { connector: "house" }, member)).id).toBe("house")
  expect((await good("connectors.calls", {}, member)).items).toEqual([])
  // The key is needed as long as something uses it, and whoever takes it away reads that first.
  const gone = await yes("secrets.remove", { name: "HOUSE" })
  expect(JSON.stringify(gone)).toContain("house")
  expect((await good("connectors.remove", { connector: "house" })).state).toBe("off")
  expect((await good("connectors.list")).items).toEqual([])
}, 60_000)

test("a secret is asked for by name, put in, changed only with a yes, tried and taken away", async () => {
  await good("secrets.prepare", { name: "MAIL", about: "Sends the letters", hosts: ["mail.example.com"] })
  expect((await good("secrets.list")).items.find(({ name }: any) => name === "MAIL")).toMatchObject({ state: "missing" })
  expect((await call("secrets.test", { name: "MAIL" })).body.code).toBe("not-now")
  expect(await good("secrets.set", { name: "MAIL", value: "made-up-mail-1" })).toMatchObject({ state: "ready", hosts: ["mail.example.com"] })
  await yes("secrets.change", { name: "MAIL", hosts: ["mail.example.com", "post.example.com"] })
  expect((await good("secrets.list")).items.find(({ name }: any) => name === "MAIL").hosts).toEqual(["mail.example.com", "post.example.com"])
  expect((await good("secrets.used", { name: "MAIL" }, member)).items).toEqual([])
  await yes("secrets.remove", { name: "MAIL" })
  expect((await good("secrets.list")).items.map(({ name }: any) => name)).not.toContain("MAIL")
}, 60_000)

test("a package of a folder is looked at by an owner, taken over with a yes, switched off and on, and taken out", async () => {
  const folder = join(it.root, "notes"), source = folder
  mkdirSync(join(folder, "skills/release-notes"), { recursive: true })
  writeFileSync(join(folder, "skills/release-notes/SKILL.md"), "---\nname: release-notes\ndescription: How notes on a release are written here. Use it when a task asks for release notes.\n---\n# Notes\n\nWrite one line for each change that a person can see.\n")
  writeFileSync(join(folder, "LICENSE"), "MIT License\n")
  expect((await call("plugins.look", { source }, viewer)).body.code).toBe("person-only")
  const offer = await good("plugins.look", { source })
  expect(offer.parts).toMatchObject([{ kind: "skill", name: "release-notes" }])
  await yes("plugins.install", { source, digest: offer.digest })
  const [plugin] = (await good("plugins.list", {}, viewer)).items
  expect(plugin).toMatchObject({ state: "on" })
  await good("plugins.switch", { plugin: plugin.id, on: false })
  expect((await good("plugins.list")).items[0]).toMatchObject({ state: "off" })
  await yes("plugins.switch", { plugin: plugin.id, on: true })
  expect((await good("plugins.list")).items[0]).toMatchObject({ state: "on" })
  await good("plugins.remove", { plugin: plugin.id })
  expect((await good("plugins.list")).items).toEqual([])
}, 60_000)

test("a wish is noted by whoever works here, and there is nothing to settle before something was made", async () => {
  expect((await call("wishes.add", { what: "Knows how our release notes are written" }, viewer)).body.code).toBe("role")
  const wish = await good("wishes.add", { what: "Knows how our release notes are written" }, member)
  expect((await good("wishes.list", {}, viewer)).items).toMatchObject([{ id: wish.id }])
  expect((await call("wishes.add", { what: "More" })).status).toBeGreaterThanOrEqual(400)
  const undo = await call("wishes.undo", { wish: wish.id })
  expect(undo.status).toBeGreaterThanOrEqual(400)
  expect((await call("wishes.settle", { wish: wish.id, seen: "nothing", take: true })).status).toBeGreaterThanOrEqual(400)
  expect((await good("wishes.usage", {}, viewer)).items).toBeArray()
})

test("every setting is read with its reason, and what can be changed is changed on each level and put back", async () => {
  const from = { connector: `${house.url}/npm`, like: "npm", name: "house", secret: "HOUSE" }
  await good("secrets.set", { name: "HOUSE", value: KEY, hosts: ["127.0.0.1"], about: "Packages" })
  await yes("connectors.add", { ...from, tools: { get_package: "read" }, roles: ["coder"] })
  const set = await all("settings.list"), wrong: string[] = [], changed: string[] = []
  const nameOf = (key: string): string => set.find(item => settingOf(item.key)?.key === key)?.key ?? key.replace("<project>/", `local/${project}/`).replace("<project>", project).replace("<connector>", "house").replace("<list>", "mcp-registry").replace(/<(\w+)>/g, "$1-one")
  for (const setting of settings) {
    const key = nameOf(setting.key), { status, body } = await call("settings.get", { key })
    // Nothing of that kind is here, such as a schedule or a second model. Then it says who keeps it, or that there is none.
    if (status !== 200) { if (!setting.key.includes("<") || !/does not stand with the settings here|There is no setting/.test(body.detail)) wrong.push(`${key}: ${body.detail}`); continue }
    if (!body.setting.about || !body.setting.from) wrong.push(`${key}: no reason`)
    // Whoever cannot change it here reads why, or which call does it, and that call is there.
    for (const name of body.fixed?.match(/\b[a-z]+\.[a-z_]+\b/g) ?? []) if (isName(name) && !(it.service.own as Record<string, unknown>)[name]) wrong.push(`${key}: nobody answers ${name}`)
    if (body.fixed) continue
    const { holds } = setting, now = body.setting.value, step = holds.is === "megabytes" ? 1024 : 1, next = "least" in holds ? (Number(now) + step <= (holds.most ?? Infinity) ? Number(now) + step : Number(now) - step) : holds.is === "switch" ? !now : holds.is === "choice" ? Object.keys(holds.options).find(option => option !== now) : null
    if (next === null || next === undefined || /^autonomy\.(plan|merge)$/.test(key)) continue
    const value = "most" in holds && holds.most === 1 ? Number(now) / 2 : next, put = async (name: Name, input: object): Promise<string | null> => { const said = await call(name, { key, ...input }); if (said.status === 202) { await sayYes((method, path, o) => ask(method, path, o), { error: `daychain confirm ${said.body.code}` }); return null } return said.status === 200 ? null : said.body.detail }
    // Where the files say it for the whole team, and for one click also what the owner chose on this computer.
    for (const layer of setting.quick ? [undefined, "person"] : [undefined]) {
      const refused = await put("settings.set", { value, ...(layer ? { layer } : {}) }), after = await good("settings.get", { key })
      if (refused || after.setting.value !== value) { wrong.push(`${key}${layer ? ` for ${layer}` : ""}: ${refused ?? `it is ${after.setting.value} and not ${value}`}`); continue }
      const back = await put("settings.reset", layer ? { layer } : {}), at = await good("settings.get", { key })
      // A value that the setup wrote into the files goes with it, and then the standard of Daychain counts.
      if (back || ![now, setting.standard].some(one => JSON.stringify(one) === JSON.stringify(at.setting.value))) wrong.push(`${key}: ${back ?? `not back, it is ${at.setting.value}`}`)
      else changed.push(key)
    }
  }
  expect(wrong).toEqual([])
  expect(changed.length).toBeGreaterThan(30)
}, 200_000)

test("words that must not leave are held back from a connected service at once, and go only with a yes", async () => {
  const send = async (): Promise<string> => { const now = (await it.service.extend.of(it.service.projects.where(project)!))!, tool = (await now.tools(CODER)).find(({ name }) => name === "house.get_package")!; return (await tool.run({ grant: CODER, computer: null, signal: AbortSignal.timeout(5_000) } as never, { name: "plant-names" })).text }
  expect(await send()).toContain("plant-names 1.2.0")
  expect((await good("settings.set", { key: "private.terms", value: "plant-names, Rossi" })).written).toBe(true)
  expect((await good("settings.get", { key: "private.terms" })).setting).toMatchObject({ value: ["plant-names", "Rossi"], from: "machine" })
  const before = house.got.length
  expect(await send()).not.toContain("1.2.0")
  expect(house.got).toHaveLength(before)
  await yes("settings.set", { key: "private.terms", value: ["Rossi"] })
  expect(await send()).toContain("plant-names 1.2.0")
  await it.again()
  await yes("settings.reset", { key: "private.terms" })
  expect((await good("settings.get", { key: "private.terms" })).setting).toMatchObject({ value: [], from: "daychain" })
}, 60_000)
const CODER = { attempt: 1, actor: "agent:coder-1", role: "coder", task: "T1", tools: ["tool_call"], write: [], deny: [], source: true, run: "none", sayTo: "none", memory: "none" } as const as never
async function all(name: Name): Promise<any[]> { const found: any[] = []; for (let after: string | undefined; ;) { const { items, next } = await good(name, { limit: 100, ...(after ? { after } : {}) }); found.push(...items); if (!next) return found; after = next } }
