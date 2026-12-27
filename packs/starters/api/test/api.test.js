import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { openNotes } from "../src/notes.js"
import { createApi } from "../src/server.js"

let folder, file, api, address
before(async () => {
  folder = await mkdtemp(join(tmpdir(), "notes-"))
  file = join(folder, "data", "notes.json")
  api = createApi(await openNotes(file))
  await new Promise(done => api.listen(0, done))
  address = `http://localhost:${api.address().port}`
})
after(async () => { api.close(); await rm(folder, { recursive: true }) })

const send = (path, method = "GET", body) => fetch(`${address}${path}`, { method, body })
const add = text => send("/notes", "POST", JSON.stringify({ text }))

test("it says that it is up", async () => {
  assert.deepEqual(await (await send("/health")).json(), { ok: true })
})

test("a note is added, listed first, kept and removed", async () => {
  await add("Buy bread")
  const made = await add("  Buy milk  "), note = await made.json()
  assert.equal(made.status, 201)
  assert.equal(note.text, "Buy milk")
  assert.deepEqual((await (await send("/notes")).json()).map(item => item.text), ["Buy milk", "Buy bread"])
  assert.deepEqual((await openNotes(file)).all().map(item => item.text), ["Buy milk", "Buy bread"])

  assert.equal((await send(`/notes/${note.id}`, "DELETE")).status, 204)
  assert.equal((await send(`/notes/${note.id}`, "DELETE")).status, 404)
  assert.deepEqual((await (await send("/notes")).json()).map(item => item.text), ["Buy bread"])
})

test("notes that come at the same time are all kept", async () => {
  const before = (await (await send("/notes")).json()).length
  await Promise.all(Array.from({ length: 20 }, (_, index) => add(`Note ${index}`)))
  assert.equal((await openNotes(file)).all().length, before + 20)
})

test("what cannot be used is refused with a reason", async () => {
  for (const body of ["", "{", "[]", "null", '{ "text": 1 }', '{ "text": "  " }', JSON.stringify({ text: "a".repeat(2001) })]) {
    const answer = await send("/notes", "POST", body)
    assert.equal(answer.status, 400, body.slice(0, 20))
    assert.equal(typeof (await answer.json()).error, "string")
  }
  assert.equal((await send("/notes", "POST", "a".repeat(100_000))).status, 413)
  assert.equal((await send("/nothing")).status, 404)
})
