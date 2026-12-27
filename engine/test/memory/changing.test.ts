// What somebody may do with a note that is there: take it over, doubt it, and bring an earlier version back.

import { afterAll, expect, test } from "bun:test"
import { join } from "node:path"
import { writeFileSync, readFileSync } from "node:fs"
import type { ActionResult, MemoryWrite, Principal } from "../../src/contract"
import { openStore, programFor } from "../../src/core"
import type { Lessons } from "../../src/loop/lessons"
import { createNoteActions, type NoteAction } from "../../src/memory/actions"
import { memories } from "../../src/look/memory"
import { cleanUp, DAY, memory } from "../context/helpers"

afterAll(cleanUp)
const ANN: Principal = "person:ann", DESK = programFor("desk", "ann"), CODER: Principal = "agent:coder-1"
const doc = (changes: Partial<MemoryWrite> = {}): MemoryWrite => ({ kind: "note", title: "Keep the old route", body: "The mobile app still calls it until the next release.", scope: ["src/api/**"], evidence: ["commit:3f9a2b1"], supersedes: null, ...changes })
const no = (result: ActionResult, about: string | RegExp): void => { expect(result.ok).toBe(false); expect(result.note).toMatch(about) }
const persons = { ok: false, needsPerson: true }

async function setup() {
  const { store: notes, dir, clock } = await memory(), store = openStore(":memory:", () => clock.at), told: NoteAction[] = []
  const lessons = { run: async (action: NoteAction) => { told.push(action); return { ok: true, note: "Every agent is told.", needsPerson: false, id: "l" } }, would: () => ({ ok: true, note: "", needsPerson: false, id: null }) } as unknown as Lessons
  const actions = createNoteActions({ store, memory: notes, dir, lessons }), look = memories({ store: notes, dir })
  const write = async (changes: Partial<MemoryWrite>, by: Principal) => { const made = await notes.write(doc(changes), by); if (!made.ok) throw new Error(made.detail); return made.doc.id }
  return { notes, dir, clock, store, actions, told, look, write, say: (action: NoteAction, actor: Principal = ANN, once: string | null = null) => actions.run(action, actor, { once }) }
}

test("a draft counts once a person takes it over, and a program cannot", async () => {
  const w = await setup(), id = await w.write({ kind: "skill", title: "Try the menu", body: "Open it with the keyboard." }, CODER)
  expect(w.notes.read(id)!.status).toBe("draft")
  expect(await w.say({ kind: "memory.adopt", id }, DESK)).toMatchObject(persons)
  expect(await w.actions.would({ kind: "memory.adopt", id }, ANN)).toMatchObject({ ok: true })
  expect(w.notes.read(id)!.status).toBe("draft")
  expect(await w.say({ kind: "memory.adopt", id })).toMatchObject({ ok: true, id })
  expect(w.notes.read(id)).toMatchObject({ status: "current", adopted: { by: ANN } })
  expect(await w.say({ kind: "memory.adopt", id })).toMatchObject({ ok: true, note: "It counts already." })
  no(await w.say({ kind: "memory.adopt", id: "note-0" }), "no such note")
  const lesson = await w.write({ kind: "lesson", title: "Dates have zones", body: "Always write the zone." }, CODER)
  expect(await w.say({ kind: "memory.adopt", id: lesson }, DESK)).toMatchObject(persons)
  expect((await w.say({ kind: "memory.adopt", id: lesson })).ok).toBe(true)
  expect(w.told).toEqual([{ kind: "lesson.adopt", id: lesson }])
})

test("a program's objection stands beside a person's note, and takes an agent's out of use", async () => {
  const w = await setup(), mine = await w.write({}, ANN), theirs = await w.write({ title: "Sort by date", body: "Newest first everywhere." }, CODER)
  no(await w.say({ kind: "memory.dispute", id: mine, why: " " }, DESK), "Say why")
  expect((await w.say({ kind: "memory.dispute", id: mine, why: "The app is gone." }, DESK)).note).toContain("until a person decides")
  expect(w.notes.read(mine)).toMatchObject({ status: "current", dispute: { by: DESK, why: "The app is gone." } })
  expect(await w.say({ kind: "memory.dispute", id: mine, why: "The app is gone." }, DESK)).toMatchObject({ ok: true, note: "That is on record already." })
  expect((await w.say({ kind: "memory.dispute", id: theirs, why: "People asked for the name." }, DESK)).note).toContain("does not count any more")
  expect(w.notes.read(theirs)!.status).toBe("disputed")
  no(await w.say({ kind: "memory.dispute", id: theirs, why: "Again." }), "does not count now anyway")
  // What a person brings back is theirs from then on, and the objection is settled.
  expect((await w.say({ kind: "memory.restore", id: theirs, version: null })).note).toBe("That version counts again.")
  expect(w.notes.read(theirs)).toMatchObject({ status: "current", dispute: null, adopted: { by: ANN }, by: CODER })
  expect(await w.say({ kind: "memory.restore", id: theirs, version: null }, DESK)).toMatchObject(persons)
  // Words that were refused may have been a secret, so they are not on record.
  const secret = ["AKIA", "IOSFODNN7EXAMPLE"].join("")
  no(await w.say({ kind: "memory.dispute", id: mine, why: `Use ${secret}` }), /./)
  expect(JSON.stringify(w.store.commands?.(0) ?? "")).not.toContain(secret)
})

test("an earlier version comes back as the newest one, once for each call, and nothing of the way is lost", async () => {
  const w = await setup(), id = await w.write({}, ANN), path = join(w.dir, w.notes.read(id)!.path), first = (await w.look.get(id))!.note.version
  writeFileSync(path, readFileSync(path, "utf8").replace("until the next release", "for ever"))
  await w.notes.sync()
  await w.say({ kind: "memory.retire", id, note: "Not true any more." })
  expect(w.notes.read(id)).toMatchObject({ status: "retired", retired: { by: ANN, why: "Not true any more." } })
  expect(await w.say({ kind: "memory.restore", id, version: null }, DESK)).toMatchObject(persons)
  no(await w.say({ kind: "memory.restore", id, version: "0123456789ab" }), new RegExp(`no version "0123456789ab" of it. There are: .*${first}`))
  no(await w.say({ kind: "memory.restore", id, version: (await w.look.get(id))!.note.version }), "what it says now, and it is retired")
  // Null is the last one that counted, and by name it is that very one.
  const back = await w.say({ kind: "memory.restore", id, version: null }, ANN, "k1")
  expect(back.ok).toBe(true)
  expect(w.notes.read(id)).toMatchObject({ status: "current", retired: null, body: "The mobile app still calls it for ever." })
  const before = (await w.look.get(id))!.earlier.length
  expect(await w.say({ kind: "memory.restore", id, version: null }, ANN, "k1")).toEqual(back)
  expect(await w.say({ kind: "memory.restore", id, version: null })).toMatchObject({ ok: true, note: "It counts as it is." })
  expect((await w.look.get(id))!.earlier).toHaveLength(before)
  expect((await w.say({ kind: "memory.restore", id, version: first })).ok).toBe(true)
  const now = (await w.look.get(id))!
  expect(now.note.body).toBe("The mobile app still calls it until the next release.")
  expect(now.earlier.map(note => note.status)).toContain("retired")
})

test("of notes that replaced one another only one counts, and what a person wrote stays a person's", async () => {
  const w = await setup(), old = await w.write({}, CODER), next = await w.write({ title: "The old route goes", body: "The app was changed, so nobody needs the route.", supersedes: old }, CODER)
  expect(w.notes.read(old)!.status).toBe("superseded")
  expect((await w.say({ kind: "memory.restore", id: old, version: null }, DESK)).ok).toBe(true)
  expect([old, next].map(id => w.notes.read(id)!.status)).toEqual(["current", "superseded"])
  expect((await w.say({ kind: "memory.restore", id: next, version: null }, DESK)).ok).toBe(true)
  expect([old, next].map(id => w.notes.read(id)!.status)).toEqual(["superseded", "current"])
  const persons_ = await w.write({ title: "Nobody touches the route", body: "The contract says so, whatever the app does.", supersedes: next }, ANN)
  expect(await w.say({ kind: "memory.restore", id: old, version: null }, DESK)).toMatchObject(persons)
  expect(w.notes.read(persons_)!.status).toBe("current")
  // What has run out by its date counts anew from the day it is brought back.
  const finding = await w.write({ kind: "finding", title: "The cache is cold", body: "The first call takes two seconds." }, CODER), until = w.notes.read(finding)!.reviewBy!
  await w.say({ kind: "memory.dispute", id: finding, why: "It was one machine." }, DESK)
  w.clock.at = until + DAY
  expect((await w.say({ kind: "memory.restore", id: finding, version: null })).ok).toBe(true)
  expect(w.notes.read(finding)!.reviewBy!).toBeGreaterThan(w.clock.at)
})
