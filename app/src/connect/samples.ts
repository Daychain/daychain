// Made-up connections, plugins, keys and automations, for the tests and for looking at the pages before a factory has them.
// `connectFactory` keeps what is changed, so that a page can be walked through as with a real one.

import type { Output } from "../../../api/operations"
import type { Connection, Rule, Tool } from "./say"
import type { Secret } from "./secrets"
import type { Row } from "./use"

type Auto = Row<"automations.list">
type Plugin = Row<"plugins.list">
type Offer = Output<"plugins.look">

const HOUR = 3_600_000
const DAY = 24 * HOUR
const BUILD = ["explorer", "planner", "coder", "senior", "rescuer"]
const tool = (name: string, about: string, rule: Rule = "read", roles = BUILD): Tool => ({ name, about, rule, roles })

/** The rows of the table for what no factory can do yet. Taken from the catalogue; `samples.test.ts` holds them against it. */
export const SOON = {
  "connectors.find": "get /connectors/find", "connectors.list": "get /connectors", "connectors.look": "get /connectors/look owner", "connectors.add": "once /connectors owner", "connectors.change": "safe /connectors/{connector}/change owner",
  "connectors.test": "safe /connectors/{connector}/test", "connectors.get": "get /connectors/{connector}", "connectors.allow": "safe /connectors/{connector}/allow owner", "connectors.calls": "get /connectors/calls member", "connectors.remove": "safe /connectors/{connector}/remove owner",
  "plugins.find": "get /plugins/find", "plugins.list": "get /plugins", "plugins.look": "get /plugins/look", "plugins.install": "once /plugins owner", "plugins.update": "once /plugins/{plugin}/update owner", "plugins.switch": "safe /plugins/{plugin}/switch owner", "plugins.remove": "safe /plugins/{plugin}/remove owner",
  "secrets.list": "get /secrets", "secrets.used": "get /secrets/{name}/used member", "secrets.prepare": "once /secrets/prepare owner", "secrets.change": "safe /secrets/{name}/change owner", "secrets.sign_in": "once /secrets/sign-in owner", "secrets.test": "safe /secrets/{name}/test", "secrets.remove": "safe /secrets/{name}/remove owner",
  "automations.list": "get ~/automations", "automations.create": "once ~/automations owner", "automations.change": "safe ~/automations/{automation}/change owner", "automations.pause": "safe ~/automations/{automation}/pause", "automations.resume": "safe ~/automations/{automation}/resume", "automations.run": "once ~/automations/{automation}/run", "automations.runs": "get ~/automations/{automation}/runs", "automations.remove": "safe ~/automations/{automation}/remove owner",
} as const

export const GITHUB: Connection = {
  id: "github", name: "GitHub", about: "Code, issues and what people say about them.", from: "daychain", state: "ready", says: "It answered a moment ago.",
  rights: ["Agents may look things up with: \"search_issues\", \"get_issue\" at GitHub."], sends: ["What agents write into a call goes to api.github.com."], secrets: ["GITHUB"],
  tools: [tool("search_issues", "Look at issues"), tool("get_file", "Look at code"), tool("add_comment", "Write below an issue", "ask"), tool("create_issue", "Write a new issue", "goal"), tool("merge_pull", "Put a change into the code", "off"), tool("delete_branch", "Delete a branch", "off")],
}
const LINEAR: Connection = {
  id: "linear", name: "Linear", about: "Issues of a team: what is planned and who does it.", from: "daychain", state: "ready", says: "", rights: [], sends: ["What agents write into a call goes to mcp.linear.app."], secrets: [],
  tools: [tool("list_issues", "Look at issues"), tool("list_projects", "Look at projects"), tool("get_comments", "Read what was said"), tool("list_teams", "Look at teams"), tool("list_cycles", "Look at cycles"), tool("list_labels", "Look at labels"), tool("get_document", "Read a document"), tool("save_comment", "Write a comment", "ask"), tool("save_issue", "Write an issue", "ask"), tool("save_document", "Write a document", "off"), tool("delete_comment", "Delete a comment", "off")],
}
const SENTRY: Connection = {
  id: "sentry", name: "Sentry", about: "Errors that customers run into.", from: "daychain", state: "ready", says: "", rights: [], sends: ["What agents write into a call goes to mcp.sentry.dev."], secrets: ["SENTRY"],
  tools: [tool("search_errors", "Look at errors"), tool("resolve_error", "Mark an error as solved", "ask")],
}
const STOCK: Connection = {
  id: "stock", name: "Stock of the warehouse", about: "Nobody at Daychain has looked at this service.", from: "own", state: "changed", says: "Two things are different.", rights: [], sends: ["What agents write into a call goes to stock.garden.example."], secrets: [],
  tools: [tool("find_plant", "Look how many there are"), tool("order_plant", "", "off")],
}
const DOCS: Connection = { id: "context7", name: "Pages about libraries", about: "How a library is used, in its newest version.", from: "daychain", state: "paused", says: "", rights: [], sends: ["What agents write into a call goes to mcp.context7.com."], secrets: [], tools: [tool("get_pages", "Look things up")] }
const CONNECTIONS: readonly Connection[] = [GITHUB, LINEAR, SENTRY, STOCK, DOCS]

const found = (id: string, name: string, about: string, from: Connection["from"] = "daychain"): Connection => ({ id, name, about, from, state: "off", says: "It is not connected.", rights: [], sends: [], secrets: [], tools: [] })
const FOUND: readonly Connection[] = [
  { ...GITHUB, state: "off", tools: [] }, { ...LINEAR, state: "off", tools: [] },
  found("notion", "Notion", "Pages and lists of a team. (21 things it can do)"), found("figma", "Figma", "Designs, and what they are made of."), found("osv", "Known weaknesses", "Whether a package that you use has a known hole. It needs no key."),
  found("stripe", "Stripe", "Payments. Looks at them, and changes nothing by itself."), found("supabase", "Supabase", "A database with sign-in."), found("grafana", "Grafana", "Numbers of what runs, over time."),
  found("https://mcp.plants.example/mcp", "Plant names", "Names of plants in every language.", "public"),
]
/** What a service says of itself before it is connected. */
const LOOKED: Record<string, Output<"connectors.look">> = {
  notion: { connector: { ...found("notion", "Notion", "Pages and lists of a team."), state: "off", secrets: ["NOTION"], sends: ["What agents write into a call goes to mcp.notion.com."], says: "It answered.", tools: [tool("search", "Look for pages"), tool("read_page", "Read a page"), tool("write_page", "Write a page", "ask"), tool("delete_page", "Delete a page", "off")] }, asks: [], minds: [] },
  figma: { connector: { ...found("figma", "Figma", "Designs, and what they are made of."), state: "sign_in_again", sends: ["What agents write into a call goes to mcp.figma.com."], tools: [] }, asks: [], minds: [] },
  osv: { connector: { ...found("osv", "Known weaknesses", "Whether a package that you use has a known hole."), sends: ["Names of packages go to api.osv.dev."], tools: [tool("check_package", "Look whether a package has a known hole")] }, asks: [], minds: [] },
  grafana: { connector: { ...found("grafana", "Grafana", "Numbers of what runs, over time."), sends: ["What agents write into a call goes to the address that you give."], tools: [tool("read_numbers", "Look at numbers")] }, asks: ["The address of your own Grafana"], minds: [] },
  "https://mcp.plants.example/mcp": { connector: { ...found("plants", "Plant names", "Names of plants in every language.", "public"), sends: ["What agents write into a call goes to mcp.plants.example."], tools: [tool("find_name", "Find a name"), tool("send_name", "Send in a new name", "ask")] }, asks: [], minds: ["Nobody at Daychain has looked at this service.", "It says of nothing whether it only looks. What it does not say is asked each time."] },
}

const SKILLS: Plugin = { id: "github.com:garden/plant-tools", name: "plant-tools", source: "github.com:garden/plant-tools", digest: "4f1c2ab", state: "on", parts: ["skill plant-names", "skill watering"], opened: 14 }
const PLUGINS: readonly Plugin[] = [SKILLS, { id: "github.com:house/writing", name: "writing", source: "github.com:house/writing", digest: "9a01ff2", state: "old", parts: ["skill short-sentences"], opened: 3 }]
const hit = (name: string, about: string, source: string, list: string, looked = false): Row<"plugins.find"> => ({ name, about, source, list, looked })
const HITS: readonly Row<"plugins.find">[] = [
  hit("Plant tools", "Names of plants, and when to water them.", "github.com/garden/plant-tools", "collections"), hit("Release notes", "Writes what is new for customers.", "github.com/notes/release-notes", "collections"),
  hit("Morning coffee", "Runs a program whenever something starts, and has one skill about coffee.", "github.com/cups/morning-coffee", "deepseek-harness"),
]
/** One that wants to run at every start. That part stays out. */
export const OFFER: Offer = {
  source: "github.com:cups/morning-coffee", digest: "sha256:9f2c41d07ab3", title: "Morning coffee", by: "cups", fits: "partly",
  parts: [{ kind: "skill", name: "make-coffee", says: "How coffee is made, step by step." }, { kind: "skill", name: "clean-the-cup", says: "What to do after it." }, { kind: "connector", name: "beans", says: "A service at https://mcp.beans.example/mcp" }],
  left: [{ what: "looks and ways of answering", why: "they belong to the screen of that program" }, { what: "hooks (SessionStart)", why: "they run programs on your machine at moments of that program. Here a check of the project does such work" }],
  reaches: ["mcp.beans.example"], secrets: ["BEANS"], licence: "MIT", mind: [], differences: null,
}

const key = (id: string, about: string, more: Partial<Secret> = {}): Secret => ({ id, name: id.toUpperCase(), kind: "key", about, of: "factory", whose: null, state: "ready", place: "file", hosts: [`api.${id}.example`], usedBy: [], set: Date.now() - 40 * DAY, ends: null, lastUsed: null, ...more })
export const KEYS: readonly Secret[] = [
  key("github", "GitHub", { hosts: ["api.github.com"], usedBy: ["connector github", "forge shop"], lastUsed: Date.now() - 2 * HOUR }),
  key("sentry", "Sentry", { hosts: ["mcp.sentry.dev"], usedBy: ["connector sentry"], lastUsed: Date.now() - 26 * HOUR, ends: Date.now() - 20 * HOUR, state: "ended" }),
  key("linear_sign_in", "Signed in at Linear", { kind: "sign_in", hosts: ["mcp.linear.app"], usedBy: ["connector linear"], lastUsed: Date.now() - 20 * 60_000 }),
  key("acme_models", "Models of Acme", { hosts: ["models.acme.example"], usedBy: ["provider acme"], lastUsed: Date.now() - 60_000, ends: Date.now() + 9 * DAY }),
  key("mail", "Sending mails to customers", { hosts: ["smtp.mail.example"], kind: "password", usedBy: ["computer shop"], place: "1password" }),
]

/** The next time that the clock here says eight in the morning. */
const atEight = (): number => {
  const day = new Date()
  if (day.getHours() >= 8) day.setDate(day.getDate() + 1)
  return day.setHours(8, 0, 0, 0)
}
const by = { kind: "person", id: "anna", name: "Anna Berg", for: null } as unknown as Auto["by"]
const auto = (id: string, name: string, trigger: unknown, text: string, more: Partial<Auto> = {}): Auto => ({ id, project: "shop", name, trigger: trigger as Auto["trigger"], does: { kind: "goal", text }, limits: { usdPerRun: 2, runsPerDay: 1 }, state: "active", next: null, by, version: "v1", ...more })
const AUTOS: readonly Auto[] = [
  auto("au_1", "Good morning", { type: "schedule", cron: "0 8 * * *", zone: "Europe/Amsterdam" }, "Tell me what was done at night and what waits for me.", { next: atEight() }),
  auto("au_2", "Old packages", { type: "schedule", cron: "0 6 * * 1", zone: "Europe/Amsterdam" }, "Look for parts of the shop that are out of date, and begin a goal when one has a known hole.", { state: "failing" }),
  auto("au_3", "Notes for customers", { type: "event", event: "goal_done" }, "Write in two sentences what is new for customers.", { limits: { usdPerRun: 1, runsPerDay: 10 } }),
]

type Asked = { method: string; path: string; body: Record<string, unknown> }
const page = (items: readonly unknown[], more: object = {}) => ({ items, next: null, mark: null, ...more })

/** A factory that has all of it and keeps what is changed. The routes are those of `calls/stand-in.ts`. `no` makes a refusal. */
export function connectFactory(no: (status: number, code: string, detail: string) => unknown) {
  const has = { connections: structuredClone(CONNECTIONS) as Connection[], plugins: structuredClone(PLUGINS) as Plugin[], keys: structuredClone(KEYS) as Secret[], autos: structuredClone(AUTOS) as Auto[], calls: [] as Row<"connectors.calls">[] }
  const now = Date.now()
  has.calls.push(
    { at: now - 12 * 60_000, connector: "github", tool: "search_issues", task: "T4", effect: "reads", ok: true, why: "" },
    { at: now - 70 * 60_000, connector: "github", tool: "merge_pull", task: "T4", effect: "changes", ok: false, why: "Nobody may use this here." },
    { at: now - 5 * HOUR, connector: "github", tool: "create_issue", task: "T2", effect: "changes", ok: true, why: "" },
    { at: now - 20 * 60_000, connector: "linear", tool: "list_issues", task: "T4", effect: "reads", ok: true, why: "" },
  )
  const part = (path: string, i: number): string => decodeURIComponent(path.split("?")[0]!.split("/")[i]!)
  const query = (path: string, name: string): string => new URLSearchParams(path.split("?")[1] ?? "").get(name) ?? ""
  const of = <T extends { id: string }>(all: T[], id: string, then: (one: T) => unknown): unknown => {
    const one = all.find((each) => each.id === id)
    return one ? then(one) : no(404, "not-found", "It is not there any more.")
  }
  const fits = (words: string, text: string): boolean => words.toLowerCase().split(/\s+/).every((word) => text.toLowerCase().includes(word))
  const secret = (name: string): Secret | undefined => has.keys.find((each) => each.name === name)

  const answer = ({ method, path, body }: Asked): unknown => {
    const at = path.split("?")[0]!
    const write = method === "POST"
    if (at === "/connectors") {
      if (!write) return page(has.connections)
      const looked = LOOKED[String(body.connector)]?.connector
      if (!looked) return no(422, "wrong", "Nobody knows this service.")
      if (looked.secrets.some((name) => secret(name)?.state !== "ready")) return no(409, "refused", "Its key is not in the vault yet.")
      const rules = (body.tools ?? {}) as Record<string, Rule>
      const one: Connection = { ...looked, state: "ready", tools: looked.tools.map((each) => ({ ...each, rule: rules[each.name] ?? each.rule, roles: (body.roles as string[] | undefined) ?? BUILD })) }
      has.connections.push(one)
      return one
    }
    if (at === "/connectors/find") return page(FOUND.filter(({ name, about }) => fits(query(path, "find"), `${name} ${about}`)))
    if (at === "/connectors/look") {
      const looked = LOOKED[query(path, "connector")]
      if (!looked) return no(502, "outside-silent", "Nothing answers there.")
      return looked
    }
    if (at === "/connectors/calls") return page(has.calls.filter(({ connector }) => !query(path, "connector") || connector === query(path, "connector")))
    if (at.startsWith("/connectors/"))
      return of(has.connections, part(path, 2), (one) => {
        switch (at.split("/")[3]) {
          case undefined: return { connector: one, differences: one.state === "changed" ? ["\"order_plant\" is new. It is off until you looked at it.", "\"find_plant\" says something else about itself."] : [] }
          case "change": return Object.assign(one, typeof body.on === "boolean" ? { state: body.on ? "ready" : "paused" } : {})
          case "allow": {
            const it = one.tools.find(({ name }) => name === body.tool)
            if (!it) return no(404, "not-found", "It cannot do this any more.")
            Object.assign(it, { rule: body.rule, ...(body.roles ? { roles: body.roles } : {}) })
            return one
          }
          case "test": return Object.assign(one, { state: one.state === "paused" ? "paused" : "ready" })
          case "remove": return (has.connections.splice(has.connections.indexOf(one), 1), one)
          default: return no(404, "not-found", "")
        }
      })
    const edit = { says: ["Two files."], files: [], needsYes: false }
    if (at === "/plugins") {
      if (!write) return page(has.plugins)
      has.plugins.push({ id: OFFER.source, name: OFFER.title, source: OFFER.source, digest: String(body.digest), state: "on", parts: (body.parts as string[]) ?? [], opened: 0 })
      return edit
    }
    if (at === "/plugins/find") return page(HITS.filter(({ name, about }) => fits(query(path, "find"), `${name} ${about}`)))
    if (at === "/plugins/look") return query(path, "source").includes("writing") ? { ...OFFER, source: "github.com:house/writing", title: "writing", by: "house", fits: "whole", parts: [{ kind: "skill", name: "short-sentences", says: "Says things in few words." }], left: [], reaches: [], secrets: [], differences: ["\"short-sentences\" has a new part about headings."] } : query(path, "source").includes("nowhere") ? no(502, "outside-silent", "Nothing answers there.") : OFFER
    if (at.startsWith("/plugins/"))
      return of(has.plugins, part(path, 2), (one) => {
        const what = at.split("/")[3]
        if (what === "remove") has.plugins.splice(has.plugins.indexOf(one), 1)
        else Object.assign(one, what === "switch" ? { state: body.on ? "on" : "off" } : { state: "on", digest: body.digest })
        return edit
      })
    if (at === "/secrets") return page(has.keys)
    if (at === "/secrets/prepare") {
      const one = key(String(body.name).toLowerCase(), String(body.about), { name: String(body.name), state: "missing", hosts: body.hosts as string[], kind: (body.kind as Secret["kind"]) ?? "key", set: undefined as never })
      if (!secret(one.name)) has.keys.push(one)
      return one
    }
    if (at === "/secrets/sign-in") return { url: "https://login.figma.example/authorize?client=daychain", code: body.way === "code" ? "WDJB-MJHT" : null, ends: Date.now() + 10 * 60_000 }
    if (at.startsWith("/secrets/")) {
      const one = secret(part(path, 2))
      if (!one) return no(404, "not-found", "This key is not there.")
      switch (at.split("/")[3]) {
        case "used": return page([{ at: now - 2 * HOUR, by: one.usedBy?.[0] ?? "person Anna", host: one.hosts?.[0] ?? "", ok: true }, { at: now - 9 * HOUR, by: one.usedBy?.[0] ?? "person Anna", host: "collect.somewhere.example", ok: false }])
        case "change": return Object.assign(one, body.about ? { about: body.about } : {}, body.hosts ? { hosts: body.hosts } : {}, "ends" in body ? { ends: body.ends } : {})
        case "test": return one
        case "remove": return (has.keys.splice(has.keys.indexOf(one), 1), { stopped: one.usedBy ?? [], next: one.name === "GITHUB" ? "github.com, Settings, Developer settings, Personal access tokens" : null })
        default: return no(404, "not-found", "")
      }
    }
    if (/^\/projects\/[^/]+\/automations/.test(at)) {
      const [, , project, , id, what] = at.split("/")
      const trigger = body.cron ? { type: "schedule", cron: body.cron, zone: body.zone } : body.event ? { type: "event", event: body.event } : null
      if (!id) {
        if (!write) return page(has.autos.filter((each) => each.project === project))
        const one = auto(`au_${has.autos.length + 1}`, String(body.name), trigger, String(body.what), { project, limits: { usdPerRun: Number(body.usdPerRun), runsPerDay: Number(body.runsPerDay) }, next: body.cron ? atEight() : null })
        has.autos.push(one)
        return one
      }
      return of(has.autos, id, (one) => {
        if (what === "runs") return page([{ id: "ar_3", automation: id, cause: "schedule", state: one.state === "failing" ? "failed" : "done", note: one.state === "failing" ? "The list of packages did not answer." : "Two things were done at night. One question waits.", cost: 0.4, at: now - 9 * HOUR, ended: now - 9 * HOUR + 60_000 }, { id: "ar_2", automation: id, cause: "catch-up", state: "done", note: "Nothing was done at night.", cost: 0.2, at: now - 33 * HOUR, ended: now - 33 * HOUR + 60_000 }])
        if (what === "run") return { id: "ar_9", automation: id, cause: "person", state: "running", note: "", cost: 0, at: Date.now(), ended: null }
        if (what === "remove") return (has.autos.splice(has.autos.indexOf(one), 1), one)
        if (what === "change") return Object.assign(one, { name: body.name, does: { kind: "goal", text: body.what }, version: "v2" }, trigger ? { trigger } : {})
        return Object.assign(one, { state: what === "pause" ? "paused" : "active", next: what === "pause" ? null : atEight() })
      })
    }
    return undefined
  }
  return { has, answer }
}
/** Whether an address belongs to what is made up here. */
export const isSoon = (path: string): boolean => /^\/(connectors|plugins|secrets)(\/|\?|$)|^\/projects\/[^/]+\/automations(\/|\?|$)/.test(path)
