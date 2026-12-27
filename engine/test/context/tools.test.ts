import { afterAll, expect, test } from "bun:test"
import type { Grant, Role } from "../../src/contract"
import type { Work } from "../../src/context/access"
import { contextTools } from "../../src/context/tools"
import { attempt, cleanUp, crewOf, EVERYBODY, grant, handoff, patch, setting, spec, work } from "./helpers"

afterAll(cleanUp)

const FILES = {
  "src/notes/save.ts": "export function saveNote(title: string) {\n  return title\n}\n",
  "docs/notes.md": "# Notes\n## Saving\nA note is saved in the table.\n",
  "docs/promises/notes.md": "# Our promise\nA saved note is never lost.\n",
  "docs/promises/inside.md": "# Inside\nA saved note goes through src/notes/save.ts.\n",
  "docs/long.md": "# Long\n" + "a line about pagination\n".repeat(1000),
}
const CREW = crewOf({ skills: [{ skill: { name: "deploying", description: "How to deploy a note service.", body: "DEPLOY BODY" }, to: EVERYBODY }] })

async function tools(changes: Partial<Work> = {}) {
  const sources = await setting(FILES, CREW)
  const now = work(sources.revision, { attempts: [attempt()], handoffs: [handoff()], change: patch(), ...changes })
  const all = contextTools({ ...sources, work: id => (id === 7 ? now : null) })
  const call = async (name: string, who: Grant | Role, args: Record<string, unknown> = {}) => {
    const def = all.deferred.find(tool => tool.name === name)!
    return def.run({ grant: typeof who === "string" ? grant(who) : who, computer: null }, args)
  }
  const refs = async (who: Grant | Role, query: string, more = {}) => [...(await call("context_search", who, { query, ...more })).text.matchAll(/^- (\S+)/gm)].map(match => match[1]!)
  return { ...sources, all, call, refs }
}

test("four tools are found on demand, each with a short hint", async () => {
  const { all } = await tools()
  expect(all.deferred.map(tool => [tool.name, tool.effect])).toEqual([["context_search", "read"], ["ref_load", "read"], ["memory_propose", "write"], ["memory_dispute", "write"]])
  for (const tool of all.deferred) expect(tool.hint.length).toBeLessThanOrEqual(160)
})

test("search finds code, documents, notes, skills, handoffs and the contract, and every ref opens", async () => {
  const { refs, call, memory } = await tools()
  const note = await memory.write({ kind: "decision", title: "Notes are saved in one table", body: "One table is enough.", scope: [], evidence: [], supersedes: null }, "person:ann")
  const found = await refs("coder", "how is a note saved, deploy, save title empty", { limit: 30 })
  const wanted = ["symbol:src/notes/save.ts#saveNote", "file:src/notes/save.ts", "doc:docs/notes.md#saving", `memory:${note.ok && note.doc.id}`, "skill:deploying", "handoff:1", "contract:G1#VAL-NOTE-001"]
  for (const ref of wanted) expect(found).toContain(ref)
  for (const ref of found) expect([ref, (await call("ref_load", "coder", { ref })).ok]).toEqual([ref, true])
  expect((await call("ref_load", "coder", { ref: wanted[3]! })).text).toContain("current decision by person:ann on 2026-01-10")
})

test("a long document comes in pieces, each naming the next", async () => {
  const { call } = await tools()
  const first = await call("ref_load", "coder", { ref: "doc:docs/long.md" })
  expect(Buffer.byteLength(first.text)).toBeLessThan(9000)
  expect(first.more).toMatch(/^doc:docs\/long\.md#L\d+-L1001$/)
  expect(first.text).toContain(`The rest is in ${first.more}`)
  const second = await call("ref_load", "coder", { ref: first.more! })
  expect(second.text).toContain(`lines ${/#L(\d+)/.exec(first.more!)![1]} to`)
})

test("the user tester reaches the contract and product documents, whatever it asks for", async () => {
  const { all, refs, call, memory } = await tools()
  await memory.write({ kind: "note", title: "Saved note internals", body: "How a saved note is stored.", scope: [], evidence: [], supersedes: null }, "person:ann")
  // Even a grant that was put together wrongly does not open the source.
  for (const who of [grant("user_tester"), grant("user_tester", { source: true, memory: "propose" }), grant("explorer", { source: false })]) {
    expect(new Set(await refs(who, "saved note save title empty message deploy", { limit: 30 }))).toEqual(new Set(["doc:docs/promises/notes.md#our-promise", "contract:G1#VAL-NOTE-001"]))
    for (const ref of ["file:src/notes/save.ts", "doc:src/notes/save.ts", "symbol:src/notes/save.ts#saveNote", "doc:docs/notes.md", "doc:docs/promises/inside.md", "handoff:1", "skill:deploying", "doc:docs/promises/notes.md/../../notes.md"])
      expect([ref, (await call("ref_load", who, { ref })).ok]).toEqual([ref, false])
    expect((await call("ref_load", who, { ref: "doc:docs/promises/notes.md" })).text).toContain("never lost")
    const task = await all.task(who)
    expect(task).toContain("VAL-NOTE-001")
    expect(task).not.toMatch(/src\/|diff --git|the form also/)
    expect((await call("context_search", who, { query: "note", kinds: ["file"] })).ok).toBe(false)
    expect((await call("memory_propose", who, { kind: "note", title: "x", body: "y", scope: [], evidence: [] })).ok).toBe(false)
  }
})

test("the reviewer cannot fetch the author's account of the work", async () => {
  const { all, refs, call, memory } = await tools()
  const own = await memory.write({ kind: "finding", title: "Author's story of saving a note", body: "Why I did it.", scope: [], evidence: ["attempt:1"], supersedes: null }, "agent:coder-1")
  const agreed = await memory.write({ kind: "decision", title: "Saving a note is one call", body: "Agreed.", scope: [], evidence: [], supersedes: null }, "agent:planner-1")
  if (!own.ok || !agreed.ok) throw new Error("not saved")
  const found = await refs("reviewer", "saving a note, the form calls it", { limit: 30 })
  // A colleague's decision is one more account, until an owner adopts it.
  for (const { doc } of [own, agreed]) expect(found).not.toContain(`memory:${doc.id}`)
  expect(await refs("coder", "saving a note, the form calls it", { limit: 30 })).toContain(`memory:${agreed.doc.id}`)
  expect(found.filter(ref => ref.startsWith("handoff:"))).toEqual([])
  for (const ref of ["handoff:1", `memory:${own.doc.id}`]) expect(await call("ref_load", "reviewer", { ref })).toMatchObject({ ok: false, text: expect.stringContaining("I cannot open") })
  expect(await all.task(grant("reviewer"))).not.toContain("the form also calls it")
  expect(await refs("coder", "saving a note, the form calls it", { limit: 30 })).toContain("handoff:1")
})

test("a session without memory rights finds no notes, and one that may only read cannot write", async () => {
  const { refs, call, memory } = await tools()
  const note = await memory.write({ kind: "note", title: "Saved note", body: "Text.", scope: [], evidence: [], supersedes: null }, "person:ann")
  if (!note.ok) throw new Error(note.detail)
  expect((await refs(grant("coder", { memory: "none" }), "saved note")).filter(ref => ref.startsWith("memory:"))).toEqual([])
  expect((await call("ref_load", grant("coder", { memory: "none" }), { ref: `memory:${note.doc.id}` })).ok).toBe(false)
  for (const mode of ["none", "read"] as const) {
    const who = grant("coder", { memory: mode })
    expect((await call("memory_propose", who, { kind: "note", title: "Something new", body: "Body.", scope: [], evidence: [] })).ok).toBe(false)
    expect((await call("memory_dispute", who, { id: note.doc.id, why: "No." })).ok).toBe(false)
  }
  expect(memory.all()).toHaveLength(1)
})

test("a proposal carries the session's own name and attempt, never one the model claims", async () => {
  const { call, memory } = await tools()
  const args = { kind: "finding", title: "Saving twice stores two notes", body: "Pressing Save twice stores the note twice.", scope: ["src/notes/**"], evidence: ["commit:abc1234"], by: "person:ann", actor: "person:ann" }
  expect(await call("memory_propose", "coder", args)).toMatchObject({ ok: true })
  expect(memory.all()[0]).toMatchObject({ by: "agent:coder-1", evidence: ["commit:abc1234", "attempt:7"], status: "current" })
  expect(await call("memory_propose", "coder", { ...args, title: "Another thing altogether", body: "Unrelated words here.", evidence: [] })).toMatchObject({ ok: false, text: expect.stringContaining("has to point at what shows it") })
  expect((await call("memory_propose", "coder", { ...args, kind: "lesson", title: "Test saving twice", body: "Try two quick presses." })).text).toContain("draft until someone else agrees")
  expect((await call("memory_propose", "coder", { ...args, kind: "plan" })).ok).toBe(false)
  for (const wrong of [{ kind: "note" }, { ...args, title: 5 }, { ...args, scope: "x" }, { ...args, evidence: [{}] }, { ...args, supersedes: 9 }]) expect((await call("memory_propose", "coder", wrong)).ok).toBe(false)
})

test("an agent can dispute a note and the next reader sees that", async () => {
  const { call, memory } = await tools()
  const note = await memory.write({ kind: "decision", title: "Keep titles short", body: "At most ten characters.", scope: [], evidence: [], supersedes: null }, "person:ann")
  if (!note.ok) throw new Error(note.detail)
  expect((await call("memory_dispute", "coder", { id: `memory:${note.doc.id}`, why: "The contract allows eighty." })).ok).toBe(true)
  expect((await call("ref_load", "tester", { ref: `memory:${note.doc.id}` })).text).toContain("agent:coder-1 disagrees: The contract allows eighty.")
  expect((await call("memory_dispute", "coder", { id: "decision-none", why: "x" })).ok).toBe(false)
})

test("opening a skill is recorded with the attempt that did it", async () => {
  const { call, skills } = await tools()
  expect((await call("ref_load", "coder", { ref: "skill:deploying" })).text).toContain("DEPLOY BODY")
  expect((await call("ref_load", "coder", { ref: "skill:none" })).ok).toBe(false)
  expect(skills.loads()).toMatchObject([{ skill: "deploying", attempt: 7 }])
})

test("a session that has ended, or that belongs to another task, gets nothing", async () => {
  const { all, call } = await tools()
  for (const who of [grant("coder", { attempt: 99 }), grant("coder", { task: "T2" }), grant("coder", { task: null })]) {
    expect(await all.task(who)).toContain("has ended")
    for (const [name, args] of [["context_search", { query: "note" }], ["ref_load", { ref: "file:src/notes/save.ts" }], ["memory_propose", { kind: "note", title: "a", body: "b", scope: [], evidence: [] }]] as const)
      expect([name, (await call(name, who, args)).ok]).toEqual([name, false])
  }
})

test("the core task tool gives the coder its task and last refusal again", async () => {
  const { all } = await tools({ task: { id: "T1", spec: spec({ title: "Its title" }) } })
  const text = await all.task(grant("coder"))
  expect(text).toContain("Its title")
  expect(text).toContain("the empty title is stored")
})

test("a search without usable words or with unknown kinds says what to do", async () => {
  const { call } = await tools()
  expect((await call("context_search", "coder", { query: " ?? " })).text).toContain("at least one word")
  expect((await call("context_search", "coder", {})).ok).toBe(false)
  expect((await call("context_search", "coder", { query: "note", kinds: ["secrets"] })).text).toContain("You can search in")
  expect((await call("context_search", "coder", { query: "zebra" })).text).toContain("I found nothing")
})
