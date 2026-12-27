// All of it for one factory: what is approved is what the vault allows, what a session
// finds in the engine's own tool server, and what goes out with a key.

import { afterEach, describe, expect, test } from "bun:test"
import { addConnector, removeConnector } from "../src"
import type { Use } from "../../vault/contract"
import { connectLook } from "../src/commands"
import { clean as cleanFolders, client as missing } from "./connect/help"
import { served } from "./connect/servers"
import { SKILL, workshop } from "./grow/help"
import { clean, value } from "./plugins/help"
import { end, HOUSE, KEY, owner, session, together, type Together } from "./together"

afterEach(async () => { await end(); clean(); cleanFolders() })

const yes = async ({ whole }: Together): Promise<void> => { const { toApprove } = whole.resolution(); if (toApprove) value(await whole.approve({ digest: toApprove, by: owner, via: "app" })) }
/** Tried, written, and approved. */
async function connected(at: Together, entry = HOUSE()): Promise<void> {
  const tried = await at.whole.try({ name: "house", entry }, owner)
  value(await at.whole.apply(value(await addConnector(at.where, { name: "house", from: null, entry, tried }))))
  await yes(at)
}
const refused = (at: Together, by = "house"): Promise<string> => at.vault.door.send({ factory: at.whole.factory, project: null, secret: "HOUSE_NPM", by: { kind: "connector", name: by }, role: "coder", task: "T1", attempt: 1, person: null }, new Request("https://packages.house.example/npm/plants")).then(() => "sent", (error: { why?: string }) => error.why ?? String(error))

describe("a connector with a key", () => {
  test("nothing goes out before its key, before the yes, or for another role, and then it does", async () => {
    const at = await together(), entry = HOUSE()
    const without = await at.whole.try({ name: "house", entry }, owner)
    expect(without.ok).toBe(true)
    expect(at.got).toHaveLength(0)

    await at.key()
    const tried = await at.whole.try({ name: "house", entry }, owner)
    expect(tried.tools.map(tool => tool.name)).toEqual(["get_package", "list_versions", "search_packages"])
    // What the vault allowed for the trial is gone with it.
    expect(await refused(at)).toBe("no_rule")

    const change = value(await addConnector(at.where, { name: "house", from: null, entry, tried }))
    expect(value(await at.whole.apply(change)).state).toBe("waiting")
    expect(await refused(at)).toBe("no_rule")
    expect((await session(at.whole, 1)).names).toEqual(["missing"])

    await yes(at)
    expect(at.whole.resolution().state).toBe("ready")
    const coder = await session(at.whole, 2), reviewer = await session(at.whole, 3, "reviewer")
    expect(coder.names).toEqual(["house.get_package", "house.list_versions", "missing"])
    expect(reviewer.names).toEqual(["missing"])

    expect((await coder.call("tool_search", { query: "versions of a package" })).text).toContain("house.list_versions")
    const answer = await coder.call("tool_call", { name: "house.get_package", args: { name: "plants" } })
    expect(answer.isError).toBe(false)
    expect(answer.text).toContain("plants 1.2.0")
    // The service sent the key back in its answer. The agent does not get it.
    expect(answer.text).toContain("Your header was")
    expect(answer.text).not.toContain(KEY)
    expect(at.got.map(one => one.headers["authorization"])).toEqual([`Bearer ${KEY}`])
    expect((await reviewer.call("tool_call", { name: "house.get_package", args: { name: "plants" } })).isError).toBe(true)
    expect((await coder.call("tool_call", { name: "house.search_packages", args: { words: "plants" } })).isError).toBe(true)
    expect(at.got).toHaveLength(1)
    expect(at.whole.calls({ limit: 5 })).toMatchObject([{ connector: "house", tool: "get_package", role: "coder", host: "packages.house.example", ok: true }])
    expect(at.vault.record({ secret: "HOUSE_NPM", limit: 5 }).uses[0]).toMatchObject({ host: "packages.house.example", task: "T1", attempt: 2, role: "coder", result: 200 })
  })

  test("a session goes on with what counts now when the files change under it", async () => {
    const at = await together()
    await at.key()
    await connected(at)
    const coder = await session(at.whole, 1), ask = (name: string) => coder.call("tool_call", { name, args: { name: "plants" } })
    expect((await ask("house.list_versions")).isError).toBe(false)
    // One tool less takes nothing but that tool, and asks nobody.
    const less = HOUSE({ tools: { get_package: "read" } })
    await connected(at, less)
    expect((await ask("house.list_versions")).text).toContain("cannot be used any more")
    expect((await ask("house.get_package")).isError).toBe(false)
    value(await at.whole.apply(value(await removeConnector(at.where, "house"))))
    expect((await ask("house.get_package")).text).toContain("cannot be used any more")
    expect(await refused(at)).toBe("no_rule")
  })

  test("calls that run are not cut off by a change, and those that come meanwhile wait for it", async () => {
    const at = await together()
    await at.key()
    await connected(at)
    const coder = await session(at.whole, 1), call = () => coder.call("tool_call", { name: "house.get_package", args: { name: "plants" } })
    const all = [call(), call(), connected(at, HOUSE({ limits: { callsPerDay: 40 } })), call()]
    for (const answer of await Promise.all(all)) if (answer) expect(answer).toMatchObject({ isError: false })
    expect(at.whole.state()).toMatchObject([{ name: "house", today: { calls: 3 } }])
  })

  test("a trial beside one that works takes nothing away, and nobody else gets its rule", async () => {
    const at = await together()
    await at.key(["packages.house.example"])
    await connected(at)
    const coder = await session(at.whole, 1)
    const [tried, answer] = await Promise.all([at.whole.try({ name: "house-two", entry: HOUSE() }, owner), coder.call("tool_call", { name: "house.get_package", args: { name: "plants" } })])
    expect(tried.ok).toBe(true)
    expect(answer.isError).toBe(false)
    expect(await refused(at, "house-two")).toBe("no_rule")
    expect(await refused(at)).toBe("sent")
  })

  test("what else the service uses a key for stays allowed beside the connectors, as long as it says so", async () => {
    // The vault takes one list for a factory. A second place that gave it one would take the connectors away, or be taken away by them.
    let beside: Use[] = [{ secret: "HOUSE_NPM", by: { kind: "forge", project: "acme/todo" }, how: "door", hosts: ["packages.house.example"], put: { header: "authorization", before: "Bearer " }, roles: null, as: "factory" }]
    const at = await together({ more: { beside: () => beside } }), forge = (): Promise<string> => at.vault.door.send({ factory: at.whole.factory, project: "acme/todo", secret: "HOUSE_NPM", by: { kind: "forge", project: "acme/todo" }, role: null, task: null, attempt: null, person: null }, new Request("https://packages.house.example/npm/plants")).then(() => "sent", (error: { why?: string }) => error.why ?? String(error))
    await at.key()
    expect(await forge()).toBe("sent")
    await connected(at)
    expect([await refused(at), await forge()]).toEqual(["sent", "sent"])
    beside = []
    await at.whole.follow()
    expect([await refused(at), await forge()]).toEqual(["sent", "no_rule"])
    beside = [{ secret: "HOUSE_NPM", by: { kind: "forge", project: "acme/todo" }, how: "door", hosts: ["packages.house.example"], put: { header: "authorization", before: "" }, roles: null, as: "factory" }]
    await at.whole.close()
    expect([await refused(at), await forge()]).toEqual(["no_rule", "no_rule"])
  })

  test("after the end none of its keys can be used", async () => {
    const at = await together()
    await at.key()
    await connected(at)
    const coder = await session(at.whole, 1)
    expect(await refused(at)).toBe("sent")
    await at.whole.close()
    expect(await refused(at)).toBe("no_rule")
    expect((await coder.call("tool_call", { name: "house.get_package", args: { name: "plants" } })).isError).toBe(true)
    // Twice is nothing special.
    await at.whole.close()
  })
})

describe.skipIf(missing !== null)("a real server for agents that wants a key", () => {
  test("whoever just looks shows it no key, and the service hears who asks only from a person", async () => {
    const server = served("new", { every: request => (request.headers.get("authorization") ? undefined : new Response("no", { status: 401 })) })
    const at = await together({ services: { "mcp.garden.example": got => server.serve(new Request(`https://${got.host}${got.path}`, { method: got.method, headers: got.headers, ...(got.body ? { body: got.body } : {}) })) } })
    await at.key(["mcp.garden.example"])
    const words = { what: "https://mcp.garden.example/mcp", name: "garden", key: "HOUSE_NPM", tools: { find: "read" as const } }
    const look = await connectLook(at.whole, words, "agent:coder")
    expect(look.ok).toBe(false)
    expect(look.says).toContain("The key HOUSE_NPM was not used for this. It goes there only when a person asks.")
    // Only the vault's door leads into this made-up internet, and nothing came through it.
    expect(at.got).toEqual([])
    const mine = await connectLook(at.whole, words, owner)
    expect(mine.tried.tools.map(tool => tool.name)).toEqual(["find", "save", "wipe"])
    expect(new Set(at.got.filter(one => one.headers["authorization"]).map(one => one.host))).toEqual(new Set(["mcp.garden.example"]))
  })
})

describe("what is missed", () => {
  const miss = { kind: "knowledge", what: "I did not know how release notes are written here.", instead: "I guessed from the last one.", minutes: 5 }

  test("a skill that agents missed goes in, and the next session's factory has it", async () => {
    const at = await together({ shop: workshop({ before: { T1: { passed: true, usd: 0.4 }, T2: { passed: true, usd: 0.4 } }, after: { T1: { passed: true, usd: 0.1, used: true }, T2: { passed: true, usd: 0.1, used: true } } }).shop })
    for (const [attempt, task] of [[1, "T1"], [2, "T1"], [3, "T2"]] as const) expect((await (await session(at.whole, attempt, "coder", task)).call("tool_call", { name: "missing", args: miss })).text).toContain("Noted")
    const before = at.whole.resolution().inForce!.digest, proposal = await at.whole.grow.work(null)
    expect(proposal).toMatchObject({ kind: "skill", goesIn: { kind: "by_itself" } })
    expect(at.whole.resolution().inForce!.digest).not.toBe(before)
    expect(at.whole.resolution().inForce!.crew.coder.skills.map(skill => skill.name)).toContain("release-notes")
  })

  test("a session that had read an answer from outside cannot bring anything in without a yes", async () => {
    const shop = workshop({ make: [{ "skills/release-notes/SKILL.md": SKILL() }], before: { T1: { passed: true, usd: 0.4 }, T2: { passed: true, usd: 0.4 } }, after: { T1: { passed: true, usd: 0.1, used: true }, T2: { passed: true, usd: 0.1, used: true } } }).shop, at = await together({ shop })
    await at.key()
    await connected(at)
    for (const [attempt, task] of [[1, "T1"], [2, "T1"], [3, "T2"]] as const) {
      const coder = await session(at.whole, attempt, "coder", task)
      if (attempt === 2) await coder.call("tool_call", { name: "house.get_package", args: { name: "plants" } })
      await coder.call("tool_call", { name: "missing", args: miss })
    }
    const proposal = await at.whole.grow.work(null)
    expect(proposal).toMatchObject({ afterStrangers: true, goesIn: { kind: "owner" } })
    expect(at.whole.resolution().inForce!.crew.coder.skills.map(skill => skill.name)).not.toContain("release-notes")
    value(await at.whole.grow.settle(proposal!.id, true, owner))
    expect(at.whole.resolution().inForce!.crew.coder.skills.map(skill => skill.name)).toContain("release-notes")
    value(await at.whole.grow.undo(proposal!.id, owner))
    expect(at.whole.resolution().inForce!.crew.coder.skills.map(skill => skill.name)).not.toContain("release-notes")
  })
})
