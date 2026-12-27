import { afterAll, expect, test } from "bun:test"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { MemoryWrite } from "../../src/contract"
import { memories } from "../../src/look/memory"
import type { MemoryStore } from "../../src/memory/store"
import { cleanUp, memory } from "../context/helpers"

afterAll(cleanUp)
const note = (title: string, over: Partial<MemoryWrite> = {}): MemoryWrite => ({ kind: "note", title, body: `About ${title}.`, scope: [], evidence: [], supersedes: null, ...over })
const put = async (store: MemoryStore, doc: MemoryWrite): Promise<string> => { const made = await store.write(doc, "agent:coder-1"); if (!made.ok) throw new Error(made.detail); return made.doc.id }

test("notes are found by words and kind, and come in parts", async () => {
  const { store, dir, clock } = await memory(), look = memories({ store, dir }), ids: string[] = []
  for (let n = 0; n < 7; n++) { clock.at += 1000; ids.push(await put(store, note(`Bell ${n}`, { body: `${["Oak", "Elm", "Ash", "Fir", "Yew", "Box", "Bay"][n]} stands by it.`, ...(n % 2 ? { kind: "decision" } : {}) }))) }
  const newest = ids.toReversed()
  expect(look.find({ limit: 3 })!.map(item => item.id)).toEqual(newest.slice(0, 3))
  expect(look.find({ limit: 3, after: newest[2]! })!.map(item => item.id)).toEqual(newest.slice(3, 6))
  expect(look.find({ limit: 3, after: newest[6]! })).toEqual([])
  expect(look.find({ limit: 3, after: "gone" })).toBeNull()
  expect(look.find({ limit: 10, kind: "decision" })!.map(item => item.id)).toEqual(newest.filter(id => ids.indexOf(id) % 2))
  expect(look.find({ limit: 10, find: "fir stands" })![0]!.id).toBe(ids[3]!)
  expect(look.find({ limit: 10, find: "bell", kind: "decision" })).toHaveLength(3)
  expect(look.find({ limit: 10, find: "whale" })).toEqual([])
})

test("a note comes with its earlier versions, who made them and when", async () => {
  const { store, dir, clock } = await memory(), look = memories({ store, dir }), id = await put(store, note("The bell"))
  expect((await look.get(id))!.earlier).toEqual([])
  const first = (await look.get(id))!.note
  clock.at += 60_000
  await store.dispute(id, "It rings twice.", "agent:reviewer-1")
  clock.at += 60_000
  await store.retire(id, "It is gone.", "person:ana")
  const found = (await look.get(id))!
  expect(found.note).toMatchObject({ id, status: "retired" })
  expect(found.earlier.map(item => [item.status, item.made.by])).toEqual([["disputed", "agent:reviewer-1"], ["current", "agent:coder-1"]])
  expect(found.earlier.at(-1)!.version).toBe(first.version)
  expect(found.earlier.at(-1)!.dispute).toBeNull()
  expect(new Set([found.note, ...found.earlier].map(item => item.version)).size).toBe(3)
  // The list and the note itself name the same version.
  expect(look.find({ limit: 1 })![0]!.version).toBe(found.note.version)
  expect(await look.get("none")).toBeNull()
})

test("a file that a person changed by hand shows as it is now, with what it was, and a secret in it stays hidden", async () => {
  const { store, dir } = await memory(), look = memories({ store, dir }), id = await put(store, note("The door")), path = join(dir, store.read(id)!.path)
  writeFileSync(path, readFileSync(path, "utf8").replace("About The door.", "It is locked at night."))
  const found = (await look.get(id))!
  expect(found.note).toMatchObject({ body: expect.stringContaining("locked at night"), by: "person:local" })
  expect(found.earlier).toHaveLength(1)
  expect(found.earlier[0]!.body).toContain("About The door.")
  writeFileSync(path, readFileSync(path, "utf8").replace("It is locked at night.", `The key is ghp_${"a1B2".repeat(9)}.`))
  const hidden = (await look.get(id))!
  expect(hidden.note.problem).toBeTruthy()
  expect(JSON.stringify(hidden)).not.toContain("ghp_")
  // Also once it is on record: every version is read the way the note itself is.
  await store.sync()
  writeFileSync(path, readFileSync(path, "utf8").replace(/The key is \S+/, "No key here."))
  expect(JSON.stringify((await look.get(id))!)).not.toContain("ghp_")
})
