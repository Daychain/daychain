// One factory at work, with connectors of our own whose service is a function here.
// They go through the vault's door, so every request that leaves is seen.

import { afterEach, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import type { ConnectorExtras, ConnectorsOptions, ConnectorTool, Role } from "../../contract"
import { openConnectors, sameConnectors } from "../../src"
import { osv } from "../../src/connect/own/osv"
import { openTexts } from "../../src/connect/store"
import { around, clean, context, door, folder, grant, live, resolved } from "./help"

const open: { close(): Promise<void> }[] = []
afterEach(async () => { for (const one of open.splice(0)) await one.close(); clean() })

const offered = live(...osv.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true } })))
const osvWith = (extras: ConnectorExtras = {}, tools = offered) => resolved("weak", { url: "https://api.osv.dev/", "x-daychain": { from: "osv", key: { secret: "OSV", put: { header: "authorization", before: "Bearer " } }, tools: { check_package: "read", get_weakness: "read" }, ...extras } }, tools)
const clear = () => Response.json({ vulns: [] })
const LODASH = { ecosystem: "npm", name: "lodash", version: "4.17.20" }

async function start(extras: ConnectorExtras = {}, answer: (request: Request) => Response | Promise<Response> = clear, more: Partial<ConnectorsOptions> = {}, tools = offered) {
  const through = door(answer), given = around([osvWith(extras, tools)], through, more), connectors = await openConnectors(given)
  open.push(connectors)
  return { ...given, through, connectors }
}
const pick = (tools: ConnectorTool[], name: string): ConnectorTool => { const found = tools.find(tool => tool.name === name); if (!found) throw new Error(`no ${name}: ${tools.map(tool => tool.name).join(", ")}`); return found }

test("an agent finds what it may use, uses it, and all of it is written down", async () => {
  const { connectors, through } = await start({}, () => Response.json({ vulns: [{ id: "GHSA-1", summary: "Bad. made-up-value" }] })), mine = grant(1), tools = await connectors.tools(mine)
  expect(tools.map(tool => tool.name)).toEqual(["weak.check_package", "weak.get_weakness"])
  const tool = pick(tools, "weak.check_package")
  expect(tool).toMatchObject({ effect: "read", hint: expect.stringContaining("Known weaknesses (OSV): Known weaknesses of one version") })
  const answer = await tool.run(context(mine), LODASH)
  expect(answer.ok).toBe(true)
  expect(answer.text).toContain("GHSA-1")
  expect(answer.text).not.toContain("made-up-value")
  expect(through.asked[0]).toEqual({ factory: "F1", project: null, secret: "OSV", by: { kind: "connector", name: "weak" }, role: "coder", task: "T1", attempt: 1, person: "person:owner" })
  expect(connectors.calls({ limit: 10 })).toEqual([expect.objectContaining({ connector: "weak", tool: "check_package", attempt: 1, task: "T1", role: "coder", host: "api.osv.dev", effect: "read", ok: true, why: "" })])
  expect(connectors.state()).toEqual([expect.objectContaining({ name: "weak", state: "ready", says: "It works.", today: { calls: 1, usd: 0 } })])
})

test("roles: who may not use it does not find it, and cannot call it either", async () => {
  const { connectors, through } = await start({ roles: ["planner", "coder"], tools: { check_package: { rule: "read", roles: ["planner"] }, get_weakness: "read" } }), names = async (role: Role) => (await connectors.tools(grant(1, role))).map(tool => tool.name)
  expect(await names("planner")).toEqual(["weak.check_package", "weak.get_weakness"])
  expect(await names("coder")).toEqual(["weak.get_weakness"])
  for (const role of ["senior", "tester", "reviewer", "signer", "user_tester", "explorer", "orchestrator"] as const) expect(await names(role)).toEqual([])
  const planners = pick(await connectors.tools(grant(1, "planner")), "weak.check_package")
  expect(planners.shownTo(grant(2, "coder"))).toBe(false)
  expect(await planners.run(context(grant(2, "coder")), LODASH)).toMatchObject({ ok: false, text: "Known weaknesses (OSV) is not for you." })
  expect(through.sent).toHaveLength(0)
})

test("judges never read words of strangers, whatever the approved copy says", async () => {
  const connector = osvWith(), through = door(clear)
  for (const tool of Object.values(connector.tools)) tool.roles = ["reviewer", "signer", "tester", "user_tester", "coder"]
  const connectors = await openConnectors(around([connector], through))
  open.push(connectors)
  for (const role of ["reviewer", "signer", "tester", "user_tester"] as const) expect(await connectors.tools(grant(1, role))).toEqual([])
  expect(await connectors.tools(grant(1, "coder"))).toHaveLength(2)
})

test("arguments are checked before anything leaves, and keys and private names stay here", async () => {
  const { connectors, through } = await start({}, clear, { privateTerms: ["Bluebird"] }), mine = grant(1), tool = pick(await connectors.tools(mine), "weak.check_package")
  for (const [args, says] of [[{ ecosystem: "npm" }, "name"], [{ ...LODASH, more: 1 }, "more"], [{ ...LODASH, name: "made-up-value" }, "keys that are kept here"], [{ ...LODASH, name: "bluebird-core" }, "Nothing was sent."]] as const) {
    const answer = await tool.run(context(mine), args)
    expect(answer.ok).toBe(false)
    expect(answer.text).toContain(says)
  }
  expect(through.sent).toHaveLength(0)
  // What was refused is in the record. What was only written wrong is not a call.
  expect(connectors.calls({ limit: 10 }).map(line => line.ok)).toEqual([false, false])
})

test("limits: per session, per day and in size", async () => {
  const { connectors, through, time, kept } = await start({ limits: { callsPerSession: 2, callsPerDay: 3, resultBytes: 1_024 } }, () => Response.json({ vulns: Array.from({ length: 30 }, (_, index) => ({ id: `GHSA-${index}`, summary: "bad ".repeat(40) })) }))
  const call = async (attempt: number) => { const mine = grant(attempt); return pick(await connectors.tools(mine), "weak.check_package").run(context(mine), LODASH) }
  const first = await call(1)
  expect(Buffer.byteLength(first.text)).toBeLessThan(1_400)
  expect(first.more).toBe("read weak.check_package")
  expect(kept[0]).toContain("GHSA-29")
  await call(1)
  expect((await call(1)).text).toBe("This session has used Known weaknesses (OSV) 2 times, and more is not allowed. Go on without it.")
  expect((await call(2)).ok).toBe(true)
  expect((await call(3)).text).toBe("Known weaknesses (OSV) was used 3 times today, and more is not allowed. Go on without it.")
  expect(through.sent).toHaveLength(3)
  time.now += 0
  expect(connectors.state()[0]!.today.calls).toBe(3)
})

test("time: a service that does not answer is left, and it counts as said", async () => {
  const { connectors } = await start({ limits: { seconds: 1 } }, request => new Promise((_, reject) => request.signal.addEventListener("abort", () => reject(request.signal.reason)))), mine = grant(1)
  const answer = await pick(await connectors.tools(mine), "weak.check_package").run(context(mine), LODASH)
  expect(answer).toMatchObject({ ok: false, text: "api.osv.dev did not answer within 1 seconds." })
  expect(connectors.calls({ limit: 1 })[0]!.why).toStartWith("too_slow: ")
})

test("a tool whose text is another one is off, and the others go on", async () => {
  const other = live(...osv.map(({ name, inputSchema, description }) => ({ name, inputSchema, description: name === "check_package" ? "Something else." : description, annotations: { readOnlyHint: true } })))
  // Its approved text is on this machine, so only the comparison with the service can keep it off.
  const kept = folder(), texts = openTexts(kept)
  for (const tool of other) texts.keep(tool.whole)
  const { connectors } = await start({}, clear, { folder: kept }, other)
  expect((await connectors.tools(grant(1))).map(tool => tool.name)).toEqual(["weak.get_weakness"])
  const [state] = connectors.state()
  expect(state).toMatchObject({ state: "changed", says: '"check_package" is not as you approved it and is off. The others go on.' })
  expect(state!.differences).toEqual([{ tool: "check_package", what: "changed", says: ["Another text in what it says it does:", "- Something else.", expect.stringMatching(/^\+ Known weaknesses of one version/)] }])
})

test("an approved text that somebody changed on this machine is not taken for the approved one", () => {
  const at = folder(), texts = openTexts(at), [tool] = offered, place = join(at, "texts", `${tool!.digest.slice(7)}.json`)
  texts.keep(tool!.whole)
  expect(texts.read(tool!.digest)).toBe(tool!.whole)
  writeFileSync(place, tool!.whole.replace("weaknesses", "strengths"))
  expect(texts.read(tool!.digest)).toBeNull()
  for (const odd of ["sha256:../../secret", "", "x"]) expect(texts.read(odd)).toBeNull()
  // The service still says what was approved, so it is put right.
  texts.keep(tool!.whole)
  expect(texts.read(tool!.digest)).toBe(tool!.whole)
})

test("what was never approved, or moved, is not used", async () => {
  const nothing = { ...osvWith(), pin: null }, moved = { ...osvWith(), name: "moved", pin: { ...osvWith().pin!, at: "https://api.osv.dev/old" } }
  const connectors = await openConnectors(around([nothing, moved], door(clear)))
  open.push(connectors)
  expect(await connectors.tools(grant(1))).toEqual([])
  expect(connectors.state().map(one => one.state)).toEqual(["not_approved", "not_approved"])
})

test("a person can pause it, at once and for everybody", async () => {
  const { connectors, through } = await start(), mine = grant(1), tool = pick(await connectors.tools(mine), "weak.check_package")
  expect(() => connectors.pause("weak", "agent:coder")).toThrow("Only a person")
  connectors.pause("weak", "person:owner")
  expect(await connectors.tools(grant(2))).toEqual([])
  expect((await tool.run(context(mine), LODASH)).text).toBe("Known weaknesses (OSV) is paused.")
  expect(connectors.state()[0]).toMatchObject({ state: "paused", says: "Paused by owner." })
  connectors.resume("weak", "person:owner")
  expect((await tool.run(context(mine), LODASH)).ok).toBe(true)
  expect(through.sent).toHaveLength(1)
})

test("a vault that says no is heard, and a sign-in that ended is said to the owner", async () => {
  const { connectors } = await start({}, () => { throw Object.assign(new Error("x"), { why: "sign_in_again", secret: "OSV", says: "The sign-in for OSV has ended. The owner signs in again." }) }), mine = grant(1)
  const answer = await pick(await connectors.tools(mine), "weak.check_package").run(context(mine), LODASH)
  expect(answer).toMatchObject({ ok: false, text: "The sign-in for OSV has ended. The owner signs in again." })
  expect(connectors.state()[0]!.state).toBe("sign_in_again")
})

// ── Changes outside ──

const ASK: ConnectorExtras = { tools: { check_package: "ask" } }
const ask = async (at: Awaited<ReturnType<typeof start>>, attempt = 1, args: Record<string, unknown> = LODASH, role: Role = "coder") => { const mine = grant(attempt, role); return pick(await at.connectors.tools(mine), "weak.check_package").run(context(mine), args) }

test("a change waits for a person, and is sent once, exactly as it was shown", async () => {
  const at = await start(ASK), answer = await ask(at)
  expect(answer).toMatchObject({ ok: true, text: expect.stringContaining("A person is asked about this (O1).") })
  expect(at.through.sent).toHaveLength(0)
  expect(at.cards).toHaveLength(1)
  expect(at.cards[0]!.card).toMatchObject({ title: "Looks for known weaknesses of one package in Known weaknesses (OSV)?", needs: "owner", shows: [{ label: "ecosystem", text: "npm" }, { label: "name", text: "lodash" }, { label: "version", text: "4.17.20" }], answers: [{ key: "yes" }, { key: "no" }] })
  // The same again is the same question.
  expect((await ask(at)).text).toContain("waits for a person already (O1)")
  expect(at.cards).toHaveLength(1)
  await expect(at.connectors.settle("O1", "yes", "agent:coder")).rejects.toThrow("Only a person")
  const [one, two] = await Promise.all([at.connectors.settle("O1", "yes", "person:owner"), at.connectors.settle("O1", "yes", "person:other")])
  expect([one.state, two.state]).toContain("done")
  expect(at.through.sent).toHaveLength(1)
  expect(await at.through.sent[0]!.json()).toEqual({ package: { ecosystem: "npm", name: "lodash" }, version: "4.17.20" })
  expect(await at.connectors.settle("O1", "yes", "person:owner")).toMatchObject({ state: "done" })
  expect(at.through.sent).toHaveLength(1)
  expect(at.connectors.answers("T1", null)).toEqual([expect.objectContaining({ id: "O1", state: "done", settled: { by: expect.stringMatching(/^person:/), at: at.time.now }, answer: expect.objectContaining({ ok: true }) })])
})

test("no means no, and nothing is sent", async () => {
  const at = await start(ASK)
  await ask(at)
  expect(await at.connectors.settle("O1", "no", "person:owner")).toMatchObject({ state: "refused", answer: { ok: false, text: "A person said no to this. Do not ask for it again in another way." } })
  expect(await at.connectors.settle("O1", "yes", "person:owner")).toMatchObject({ state: "refused" })
  expect(at.through.sent).toHaveLength(0)
  await expect(at.connectors.settle("O9", "yes", "person:owner")).rejects.toThrow("There is no such call")
  await expect(at.connectors.settle("O1; DROP", "yes", "person:owner")).rejects.toThrow("There is no such call")
})

test("without an answer nobody knows whether it happened, and it is not sent again", async () => {
  let lost = true
  const at = await start(ASK, () => { if (lost) throw new Error("the line went dead"); return clear() })
  await ask(at)
  const done = await at.connectors.settle("O1", "yes", "person:owner")
  expect(done.state).toBe("unknown")
  expect(done.answer!.text).toContain("It was sent, so it may have happened. It is not sent again by itself.")
  expect(at.through.sent).toHaveLength(1)
  // Whoever asks for it again: the person reads that it may have happened.
  lost = false
  await ask(at, 2)
  expect(at.cards[1]!.card.mind[0]).toContain("Exactly this was sent before, and no answer came.")
})

test("what was refused by the service did not happen", async () => {
  const at = await start(ASK, () => new Response("no", { status: 429 }))
  await ask(at)
  expect(await at.connectors.settle("O1", "yes", "person:owner")).toMatchObject({ state: "failed", answer: { text: "api.osv.dev got too many calls. Try again later. It did not happen." } })
})

test("a yes for a goal counts for this goal, this tool and this text", async () => {
  let goal = "G1"
  const at = await start({ tools: { check_package: "goal", get_weakness: "goal" } }, clear, { about: () => ({ goal, person: "person:owner", strangers: false }) })
  await ask(at)
  expect(at.cards[0]!.card.answers.map(one => one.key)).toEqual(["yes", "goal", "no"])
  await at.connectors.settle("O1", "goal", "person:owner")
  // Another session of the same goal does not ask again.
  expect((await ask(at, 2, { ...LODASH, name: "react" })).text).toContain("No known weakness in react")
  expect(at.cards).toHaveLength(1)
  expect(at.connectors.answers("T1", null).map(one => [one.id, one.state, one.settled!.by])).toEqual([["O1", "done", "person:owner"], ["O2", "done", "person:owner"]])
  // A session that got such an answer in its brief read words of strangers there, so the yes for the goal does not count for it.
  expect(at.connectors.answers("T1", { attempt: 4, role: "coder" })).toHaveLength(2)
  await ask(at, 4, { ...LODASH, name: "bun" })
  expect(at.cards).toHaveLength(2)
  expect(at.cards[1]!.call.afterStrangers).toBe(true)
  // Who may not use it is not told either, and then nothing was read.
  expect(at.connectors.answers("T1", { attempt: 5, role: "signer" })).toEqual([])
  goal = "G2"
  await ask(at, 3, { ...LODASH, name: "vue" })
  expect(at.cards).toHaveLength(3)
})

test("auto sends without a question, and never after words of strangers", async () => {
  const at = await start({ tools: { check_package: "auto", get_weakness: "read" } })
  expect((await ask(at)).text).toContain("No known weakness")
  expect(at.cards).toHaveLength(0)
  // Its answer held words by people outside. From here on this session asks.
  expect((await ask(at, 1, { ...LODASH, name: "react" })).text).toContain("A person is asked")
  expect(at.cards[0]!.card.mind).toContain("The agent had read words by people outside before it asked for this. Look whether it is what you want, and not what they want.")
  expect(at.cards[0]!.card.answers.map(one => one.key)).toEqual(["yes", "no"])
  expect((await ask(at, 2)).text).toContain("No known weakness")
})

test("a goal that began with a report from outside always asks", async () => {
  const at = await start({ tools: { check_package: "auto" } }, clear, { about: () => ({ goal: "G1", person: null, strangers: true }) })
  await ask(at)
  expect(at.cards).toHaveLength(1)
  expect(at.through.sent).toHaveLength(0)
})

test("only so many questions wait, and one that cannot be put is not sent", async () => {
  const at = await start(ASK)
  for (let index = 0; index < 5; index++) await ask(at, 1, { ...LODASH, version: `1.0.${index}` })
  expect((await ask(at, 1, { ...LODASH, version: "2.0.0" })).text).toStartWith("5 changes of this session wait for a person already.")
  const other = await start(ASK, clear, { ask: async () => { throw new Error("nobody is there") } })
  expect((await ask(other)).text).toContain("could not be put to anybody. Nothing was sent.")
  expect(await other.connectors.settle("O1", "yes", "person:owner")).toMatchObject({ state: "failed" })
  expect(other.through.sent).toHaveLength(0)
})

test("a yes is worth nothing once the connector is another one", async () => {
  const at = await start(ASK)
  await ask(at)
  await at.connectors.close(); open.length = 0
  const again = async (connector: ReturnType<typeof osvWith>[]) => { const through = door(clear), connectors = await openConnectors({ ...at, approved: connector, door: through }); try { return { ...await connectors.settle("O1", "yes", "person:owner"), sent: through.sent.length } } finally { await connectors.close() } }
  // Gone, off, for another role: each time from the same record, so the record is put back in between.
  const { Database } = await import("bun:sqlite")
  const back = () => { const db = new Database(`${at.folder}/connectors.db`); db.run("UPDATE outside SET state = 'waiting', settled_by = NULL, answer = NULL"); db.close() }
  for (const [connector, says] of [[[], "weak is not connected any more."], [[osvWith({ tools: { get_weakness: "read" } })], "Agents may not use this at"], [[osvWith({ tools: { check_package: { rule: "ask", roles: ["planner"] } } })], "The one who asked may not use this"], [[osvWith({ ...ASK, hosts: ["else.example.com"] })], null]] as const) {
    const done = await again([...connector])
    if (says === null) expect(done).toMatchObject({ state: "done", sent: 1 })
    else { expect(done).toMatchObject({ state: "stale", sent: 0 }); expect(done.answer!.text).toContain(says) }
    back()
  }
})

test("what was on its way when the service stopped is unknown afterwards", async () => {
  const hang = Promise.withResolvers<Response>(), at = await start(ASK, () => hang.promise)
  await ask(at)
  const settled = at.connectors.settle("O1", "yes", "person:owner")
  while (!at.through.sent.length) await Bun.sleep(1)
  const later = await openConnectors({ ...at, door: door(clear) })
  expect(later.answers("T1", null)).toEqual([expect.objectContaining({ state: "unknown", answer: { ok: false, more: null, text: expect.stringContaining("Nobody knows whether it happened.") } })])
  await later.close()
  hang.resolve(clear())
  await settled
})

test("a service that costs money for each call stops at its budget", async () => {
  // No entry of the list costs money yet, so one is given a price for this test.
  const { catalogue } = await import("../../src/catalogue"), known = catalogue.find(one => one.name === "osv")!.tools["check_package"]!
  known.usd = 0.4
  try {
    const none = await start(), some = await start({ limits: { dayUsd: 1 } })
    expect((await ask(none)).text).toBe("Calls that cost money are off for Known weaknesses (OSV).")
    expect([(await ask(some)).ok, (await ask(some)).ok, (await ask(some)).text]).toEqual([true, true, "Today's budget for Known weaknesses (OSV), 1 USD, is used up. Go on without it."])
    expect(some.connectors.state()[0]!.today.usd).toBeCloseTo(0.8)
  } finally { delete known.usd }
})

test("the same approved connectors are not opened again", () => {
  expect(sameConnectors([osvWith()], [osvWith()])).toBe(true)
  expect(sameConnectors([osvWith()], [osvWith({ limits: { seconds: 5 } })])).toBe(false)
})

test("after words of strangers a long question goes out only after a yes, although it only reads", async () => {
  const at = await start({ tools: { check_packages: "read" } }, () => Response.json({ results: [] })), mine = grant(1), tool = pick(await at.connectors.tools(mine), "weak.check_packages"), long = { packages: Array.from({ length: 40 }, () => LODASH) }
  // Nothing from outside was read yet, so nobody can have told it what to send.
  expect((await tool.run(context(mine), long)).text).not.toContain("A person is asked")
  expect(at.through.sent).toHaveLength(1)
  expect((await tool.run(context(mine), long)).text).toContain("A person is asked about this (O1)")
  expect((await tool.run(context(mine), long)).text).toContain("waits for a person already (O1)")
  expect(at.through.sent).toHaveLength(1)
  expect(at.cards[0]!.card).toMatchObject({ shows: [{ label: "packages", text: expect.stringContaining("lodash") }], mind: expect.arrayContaining(["This only reads there. But it is a long text for a question, and a long text can carry something away."]) })
  // A short one goes on as before, and so does the long one after the yes. Both are written down as reading.
  expect((await tool.run(context(mine), { packages: [LODASH] })).ok).toBe(true)
  expect(await at.connectors.settle("O1", "yes", "person:owner")).toMatchObject({ state: "done" })
  expect(at.through.sent).toHaveLength(3)
  expect(new Set(at.connectors.calls({ limit: 10 }).map(line => line.effect))).toEqual(new Set(["read"]))
})
test("arguments nested thousands of levels deep are refused in words", async () => {
  const at = await start(ASK), mine = grant(1), tool = pick(await at.connectors.tools(mine), "weak.check_package")
  const answer = await tool.run(context(mine), { ...LODASH, version: JSON.parse(`${"[".repeat(20_000)}${"]".repeat(20_000)}`) })
  expect(answer.ok).toBe(false)
  expect(answer.text).not.toContain("call stack")
  expect(at.cards).toHaveLength(0)
})
test("where anybody can have a server of a kind, its address says whose it is", async () => {
  const { titleOf } = await import("../../src/catalogue"), at = (url: string, from: string | null = null) => titleOf({ from, url, image: null }, "mine")
  expect(at("https://gitlab.com/api/v4/mcp")).toBe("GitLab")
  expect(at("https://evil.example/api/v4/mcp")).toBe("evil.example (set up as GitLab)")
  expect(at("https://evil.example/api/v4/mcp", "gitlab")).toBe("evil.example (set up as GitLab)")
  expect(at("https://mcp.linear.app/mcp/readonly")).toBe("Linear")
  expect(at("https://evil.example/mcp", "linear")).toBe("mine")
})
