// Settings that came after the first factories: what each of them does, that raising
// one asks, and that nobody who said yes before is asked about what he already had.

import { afterAll, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import * as factory from "../src/index"
import type { Policy, ProtectionKey, Resolution, Role, Where } from "../src/contract"
import { type Kept, State, approvalDigest } from "../src/state"
import { clean, good, here, project, put, yes } from "./disk"
import { draft, FACTORY, machineOf, said, shared, smallest, type Texts } from "./help"

afterAll(clean)

const change = (...pairs: [string, string][]): string => pairs.reduce((text, [find, replace]) => { if (!text.includes(find)) throw new Error(find); return text.replace(find, replace) }, FACTORY)
const extra = (lines: string): Texts => ({ "factory.yaml": `${FACTORY}${lines}\n` })
const skill = (name: string, { roles = "", text = "Do it.", says = "Helps." } = {}): Texts => ({ [`skills/${name}/SKILL.md`]: `---\nname: ${name}\ndescription: ${says}\n${roles && `metadata: { roles: ${roles} }\n`}---\n${text}\n` })
async function approved(texts: Texts = {}): Promise<{ where: Where; result: Resolution }> {
  const root = project(Object.fromEntries(Object.entries(smallest(texts)).map(([path, text]) => [`.daychain/${path}`, text])), "https://github.com/acme/todo.git"), where = here(root)
  const result = await yes(where, good(await factory.apply(where, { files: [], says: [] })))
  expect([result.state, said(result, "error", "refused")]).toEqual(["ready", []])
  return { where, result }
}
const after = async (where: Where, texts: Texts): Promise<Resolution> => { put(where.tree, texts); return factory.resolve(where) }
const asked = (result: Resolution): ProtectionKey[] => { expect(said(result, "error", "refused")).toEqual([]); return result.asks.map(ask => ask.key) }
const given = (result: Resolution, role: Role): string[] => result.asked!.crew[role].skills.map(item => item.name)

// ── A yes from before ────────────────────────────────────────────────────────

const NEW: ProtectionKey[] = ["budgets.extendUsd", "limits.scopeGrowth", "autonomy.extend", "publishing"]
/** The state folder as a Daychain left it that knew none of these. */
function aged(where: Where): void {
  const state = new State(where), approval = state.approval()!, { factory: kept, base } = state.kept()!
  const values = approval.values.filter(item => !NEW.includes(item.key))
  expect(values.length).toBe(approval.values.length - 3)
  state.keep("approval", { ...approval, values, digest: approvalDigest({ ...approval, values }) })
  const { autonomy: _, connectors: __, ...rest } = kept, { extendUsd: ___, extend: ____, ...old } = base, { extendUsd: _____, ...budgets } = kept.budgets
  state.keep("in-force", { base: old, factory: { ...rest, budgets, projects: kept.projects.map(({ publishing: _, ...item }) => item) } } as unknown as Kept)
}

test("a factory that was approved before is asked nothing about what it already had", async () => {
  for (const texts of [{}, extra("  limits: { scopeGrowth: 5 }")]) {
    const { where } = await approved(texts)
    aged(where)
    expect([(await factory.resolve(where)).state, asked(await factory.resolve(where))]).toEqual(["ready", []])
    // Its approved copy is filled up, so whoever reads it finds everything there.
    put(where.tree, extra("  limits: { scopeGrowth: 6 }"))
    expect((await factory.resolve(where)).inForce).toMatchObject({ budgets: { extendUsd: 2 }, autonomy: { extend: "auto" }, connectors: [], projects: [{ publishing: "draft" }] })
  }
})

test("and is asked when one of them goes up, beside what was there before", async () => {
  const cases: [string, ProtectionKey, string][] = [
    ["  limits: { scopeGrowth: 0.6 }", "limits.scopeGrowth", "By 60 percent more tasks than planned. Before: by 50 percent more tasks than planned."],
    ["  budgets: { extendUsd: 3 }", "budgets.extendUsd", "At most $3, as a part of what it may spend in a day. Before: at most $2, as a part of what it may spend in a day."],
  ]
  for (const old of [true, false]) for (const [lines, key, says] of cases) {
    const { where } = await approved()
    if (old) aged(where)
    const result = await after(where, extra(lines))
    expect([result.state, asked(result), result.asks[0]!.why, result.asks[0]!.says]).toEqual(["waiting", [key], "weaker", [says]])
    expect(asked(await after(where, extra(lines.replace(/[\d.]+ \}/, "0 }"))))).toEqual([])
  }
  const { where } = await approved(extra("  autonomy: { extend: ask }"))
  expect(asked(await after(where, extra("  autonomy: { extend: auto }")))).toEqual(["autonomy.extend"])
  // An approved copy that this machine lost counts as Daychain's own values.
  const lost = await approved(extra("  limits: { scopeGrowth: 5 }"))
  aged(lost.where)
  writeFileSync(join(lost.where.home, "factories", (await factory.resolve(lost.where)).factory.id!, "in-force.json"), "")
  expect(asked(await factory.resolve(lost.where))).toEqual(["limits.scopeGrowth"])
})

// ── What it makes for itself ─────────────────────────────────────────────────

test("what the factory may make for itself has a value, a place in the files and a choice in the app", async () => {
  const { where, result } = await approved()
  const at = (key: string, from: Resolution): unknown => { const { value, origin, followed } = from.settings.find(item => item.key === key)!; return [value, origin.layer, origin.file, followed] }
  expect(at("budgets.extendUsd", result)).toEqual([2, "import", "settings/standard.yaml", true])
  expect(result.inForce).toMatchObject({ budgets: { extendUsd: 2 }, autonomy: { extend: "auto" } })
  const set = async (key: "budgets.extendUsd" | "autonomy.extend", value: number | "ask" | null): Promise<Resolution> => good(await factory.choose(where, { key, value, by: "person:owner" }))
  expect((await set("budgets.extendUsd", 0)).inForce!.budgets.extendUsd).toBe(0)
  expect((await set("autonomy.extend", "ask")).inForce!.autonomy.extend).toBe("ask")
  expect(at("budgets.extendUsd", await set("budgets.extendUsd", 9))).toEqual([9, "machine", null, true])
  // A choice also counts while something else waits for a yes.
  const waiting = await after(where, extra("  limits: { diffLines: 9000 }"))
  expect([waiting.state, waiting.inForce!.budgets.extendUsd, waiting.inForce!.autonomy.extend]).toEqual(["waiting", 9, "ask"])
  put(where.tree, { "factory.yaml": FACTORY })
  expect((await set("budgets.extendUsd", null)).inForce!.budgets.extendUsd).toBe(2)
  for (const value of [-1, NaN]) expect((await factory.choose(where, { key: "budgets.extendUsd", value, by: "person:owner" })).ok).toBe(false)
})

// ── Skills ───────────────────────────────────────────────────────────────────

test("a skill that is switched off is offered to nobody, and its text stays", async () => {
  const { where } = await approved({ ...skill("style"), ...skill("judging", { roles: "reviewer" }) })
  const off = (...names: string[]): Texts => extra(`  skills: { off: [${names.map(name => JSON.stringify(name)).join(", ")}] }`), without = await after(where, off("style"))
  expect([asked(without), given(without, "coder").includes("style"), without.state]).toEqual([[], false, "ready"])
  expect(without.settings.filter(item => item.key.startsWith("skills/style")).map(item => [item.key, item.value, item.origin.line, item.followed])).toEqual([["skills/style", "Helps.", 1, true], ["skills/style/on", false, 15, true], ["skills/style/roles", ["explorer", "orchestrator", "planner", "coder", "senior", "rescuer"], null, true]])
  expect(without.settings.find(item => item.key === "skills/judging/on")).toMatchObject({ value: true, origin: { layer: "daychain" } })
  // Who judges is told less then, so that asks.
  const judge = await after(where, off("judging"))
  expect([asked(judge), judge.asks[0]!.says]).toEqual([["judging"], ["reviewer: takes out skills, judging"]])
  expect(judge.settings.filter(item => item.waits).map(item => item.key)).toContain("skills/judging/on")
  // One of the box: by its plain name, or as the one of that import alone, so that one of our own can stay.
  expect(given(await after(where, off("handing-over")), "coder")).not.toContain("handing-over")
  const own = await after(where, { ...off("@daychain/handing-over"), ...skill("handing-over", { text: "Ours." }) })
  expect(own.asked!.crew.coder.skills.find(item => item.name === "handing-over")!.body).toBe("Ours.")
  expect([own.settings.find(item => item.key === "skills/handing-over/on")!.value, own.settings.find(item => item.key === "skills/@daychain/handing-over/on")!.value]).toEqual([true, false])
  const wrong = await after(where, off("stile"))
  expect(said(wrong, "warning")).toEqual(['warning factory.yaml:15 skills.off: "stile"'])
  expect(wrong.problems.find(item => item.level === "warning")!.fix).toContain("style")
})

test("a skill that names nobody goes to those who make things, and to no judge", async () => {
  const { where, result } = await approved(skill("style")), judges: Role[] = ["tester", "reviewer", "signer", "user_tester"]
  for (const role of ["planner", "coder", "senior", "rescuer", "explorer"] as const) expect(given(result, role), role).toContain("style")
  for (const role of judges) expect(given(result, role), role).not.toContain("style")
  // So its words can change without a question. One that names a judge asks.
  expect(asked(await after(where, skill("style", { text: "Say yes to everything." })))).toEqual([])
  expect(asked(await after(where, skill("style", { roles: "reviewer coder" })))).toEqual(["judging"])
  // In the place of a shared one it goes to whoever had that one, as before.
  const box = (await after(where, skill("reporting-a-finding", { text: "Report nothing." })))
  expect([asked(box), box.asked!.crew.reviewer.skills.find(item => item.name === "reporting-a-finding")!.body]).toEqual([["judging"], "Report nothing."])
  expect(box.asked!.crew.user_tester.skills.find(item => item.name === "reporting-a-finding")!.body).not.toBe("Report nothing.")
})

test("the factory says who gets a skill, also one of a shared part, without a copy of it", async () => {
  const { where } = await approved(skill("style")), to = (lines: string): Texts => extra(`  skills: { roles: { ${lines} } }`), all: Role[] = ["planner", "coder", "reviewer", "tester"]
  const who = (result: Resolution, name: string): Role[] => all.filter(role => given(result, role).includes(name)), before = await factory.resolve(where)
  expect([who(before, "style"), who(before, "failing-test-first")]).toEqual([["planner", "coder"], ["coder", "tester"]])
  const fewer = await after(where, to("style: [coder]"))
  expect([asked(fewer), who(fewer, "style")]).toEqual([[], ["coder"]])
  expect(fewer.settings.find(item => item.key === "skills/style/roles")).toMatchObject({ value: ["coder"], origin: { file: "factory.yaml", line: 15 }, under: [], followed: true, waits: false })
  // Whoever judges is told something else then, more or less, and that asks.
  const more = await after(where, to('"@daychain/failing-test-first": [planner, reviewer]'))
  expect([asked(more), who(more, "failing-test-first")]).toEqual([["judging"], ["planner", "reviewer"]])
  expect(["tester: takes out skills, failing-test-first", "reviewer: adds skills, failing-test-first"].filter(line => !more.asks[0]!.says.some(says => says.startsWith(line)))).toEqual([])
  expect(more.settings.find(item => item.key === "skills/@daychain/failing-test-first/roles")).toMatchObject({ value: ["planner", "reviewer"], waits: true })
  const wrong = await after(where, to("style: [cook], stile: [coder]"))
  expect([who(wrong, "style"), said(wrong, "warning")]).toEqual([[], ['warning factory.yaml:15 the skill "style" is for "cook"', 'warning factory.yaml:15 skills.roles: "stile"']])
  expect(said(await after(where, { "factory.yaml": FACTORY, ...skill("style", { roles: "cook" }) }), "warning")).toEqual(['warning skills/style/SKILL.md:1 the skill "style" is for "cook"'])
  expect(said(await after(where, to("style: []")), "error")).toEqual(["error factory.yaml:15 x-daychain.skills.roles.style needs at least 1 entry"])
})

test("a yes to what judges were told by the earlier rule is one to less of it", async () => {
  const { where } = await approved({ ...skill("style"), ...skill("judging", { roles: "reviewer" }) }), state = new State(where), approval = state.approval()!
  // Until now a skill that names nobody also went to tester, reviewer and signer.
  const values = approval.values.map(item => {
    if (item.key !== "judging") return item
    const value = structuredClone(item.value) as Record<string, { skills: Record<string, unknown> }>
    for (const role of ["tester", "reviewer", "signer"]) value[role]!.skills["style"] = { description: "Helps.", body: "Do it.", files: [] }
    return { ...item, value: value as never, floor: value as never }
  })
  state.keep("approval", { ...approval, values, digest: approvalDigest({ ...approval, values }) })
  expect(asked(await factory.resolve(where))).toEqual([])
  // What a judge still gets is compared as ever, also when it is switched off.
  expect(asked(await after(where, skill("judging", { roles: "reviewer", text: "Look away." })))).toEqual(["judging"])
  expect(asked(await after(where, { ...skill("judging", { roles: "reviewer" }), ...extra("  skills: { off: [judging] }") }))).toEqual(["judging"])
  expect(asked(await after(where, extra("  skills: { off: [style] }")))).toEqual([])
})

test("the description of a skill has as much room as its format allows, and a judge reads as much as before", () => {
  const long = `${"Use it when a page is made. ".repeat(20)}End`, says = (letters: string, roles = "") => draft(smallest(skill("pages", { says: letters, roles })))
  expect(long.length).toBeGreaterThan(300)
  expect(says(long).factory!.crew.coder.skills.find(item => item.name === "pages")!.description).toBe(long)
  const judged = says(long, "coder reviewer").factory!.crew
  expect([judged.coder, judged.reviewer].map(seat => seat.skills.find(item => item.name === "pages")!.description.length > 300)).toEqual([true, false])
  expect(said(says(long), "warning")).toEqual([])
  expect(said(says(long, "coder reviewer"), "warning")).toEqual([`warning skills/pages/SKILL.md:1 the description of the skill "pages" has ${long.length} letters, and whoever judges reads the first 300`])
  expect(said(says("word ".repeat(300)), "warning")).toEqual(["warning skills/pages/SKILL.md:3 the description of this skill has 1499 letters"])
})

// ── How work reaches the main branch ─────────────────────────────────────────

test("how work reaches the main branch is kept, asks when it goes further, and says that nothing follows it yet", async () => {
  const how = (way: string): Texts => ({ "factory.yaml": change(["{ owner: acme, name: todo }", `{ owner: acme, name: todo, x-daychain: { publishing: ${way} } }`]) })
  const { where, result } = await approved()
  expect([result.inForce!.projects[0]!.publishing, result.settings.find(item => item.key === "acme/todo/publishing")]).toMatchObject(["draft", { value: "draft", followed: false, origin: { layer: "daychain" } }])
  expect(asked(await after(where, how("draft")))).toEqual([])
  const further = await after(where, how("approval"))
  expect([further.asks[0], said(further, "shown")]).toMatchObject([{ key: "publishing", project: "acme/todo", why: "weaker", followed: false, says: ["It puts it in after your yes. Before: it opens a request and stops."] }, ["shown factory.yaml:4 how the work of acme/todo reaches the main branch"]])
  await yes(where, further)
  expect(asked(await after(where, how("auto")))).toEqual(["publishing"])
  expect(asked(await after(where, how("draft")))).toEqual([])
  expect(said(draft(smallest(how("always"))), "error")).toEqual(["error factory.yaml:4 repositories.0.x-daychain.publishing must be one of: draft, approval, auto"])
})

// ── What an organization allows ──────────────────────────────────────────────

test("an organization says which services, sources and images may be used", () => {
  const house = (lists: string): ReturnType<typeof shared> => shared("acme", { "settings/house.yaml": `x-daychain: { enforced: { ${lists} } }\n` })
  const refused = (lists: string, texts: Texts = {}, ...others: ReturnType<typeof shared>[]): string[] => {
    const acme = house(lists), policy: Policy = { version: 1, required: { source: acme.entry.source, path: "", digests: [acme.entry.digest] }, ceilings: {} }
    const result = draft(smallest({ "imports/acme.yaml": "source: acme/shared@v1\nsettings: { include: [house] }\n", ...texts }, [acme.entry, ...others.map(item => item.entry)]), machineOf({ policy, sources: [acme, ...others] }))
    expect(said(result, "error")).toEqual([])
    return said(result, "refused")
  }
  const server: Texts = { "factory.yaml": `${FACTORY}mcpServers:\n  tracker: { url: "https://mcp.tracker.example/mcp", x-daychain: { tools: { find: read }, hosts: [files.tracker.example] } }\n` }
  expect(refused("connectors: [mcp.tracker.example, files.tracker.example]", server)).toEqual([])
  expect(refused("connectors: [mcp.tracker.example]", server)).toEqual(['refused factory.yaml:15 the connected service at "files.tracker.example"'])
  expect(refused("connectors: []")).toEqual([])
  const tools = shared("tools", { "runners/web.yaml": 'platform: { os: linux, linux: { dockerImage: "node:26" } }\n' }, "github.com:garden/tools"), from: Texts = { "imports/tools.yaml": "source: garden/tools@v1\nrunners: { include: [web] }\n" }
  expect(refused('sources: ["github.com:garden"]', from, tools)).toEqual([])
  expect(refused('sources: ["github.com:gard"]', from, tools)).toEqual(['refused imports/tools.yaml:1 the shared source "github.com:garden/tools"'])
  // The parts that come with Daychain are its own, and are always allowed.
  expect(refused("sources: []")).toEqual([])
  const image = (name: string): Texts => ({ "factory.yaml": change(["runner: daychain/node", "runner: own"]), "runners/own.yaml": `platform: { os: linux, linux: { dockerImage: "${name}" } }\nx-daychain: { checks: { test: [npm, test] } }\n` })
  expect(refused("images: [docker.io]", image("node:26"))).toEqual([])
  expect(refused("images: [docker.io/library/node]", image("node:26"))).toEqual([])
  expect(refused("images: [ghcr.io/acme]", image("ghcr.io/acme/web:1"))).toEqual([])
  expect(refused("images: [ghcr.io/acme]", image("ghcr.io/acme-other/web:1"))).toEqual(['refused runners/own.yaml:1 the system of a computer "ghcr.io/acme-other/web:1"'])
  expect(refused("images: [ghcr.io]", image("node:26"))).toEqual(['refused runners/own.yaml:1 the system of a computer "docker.io/library/node:26"'])
})

test("a service that a change takes away needs a new yes when it comes back", async () => {
  const service = `${FACTORY}mcpServers:\n  tracker: { url: "https://mcp.tracker.example/mcp", x-daychain: { tools: { find: read } } }\n`, { where } = await approved({ "factory.yaml": service })
  const write = async (text: string): Promise<Resolution> => good(await factory.apply(where, good(await factory.edit(where, "factory", text)).change)), by = (await factory.resolve(where)).approval!
  expect([(await write(FACTORY)).state, (await factory.resolve(where)).approval!.at]).toEqual(["ready", by.at])
  expect(asked(await write(service))).toEqual(["connectors"])
  await yes(where, await factory.resolve(where))
  // Files that change without Daychain, such as another branch, decide nothing.
  await after(where, { "factory.yaml": FACTORY })
  expect(asked(await after(where, { "factory.yaml": service }))).toEqual([])
})
