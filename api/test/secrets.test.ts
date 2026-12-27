// What is marked `x-secret` never reaches the disk: not while a request waits for a yes, not after it, and not as a plain digest against which
// somebody could try words. Everything here looks at the bytes of the files themselves, with the -wal of each database.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { Answer, Ask } from "../contract"
import { list, maybe, names, secret, text, thing } from "../operations/schema"
import { digest } from "../src/fit"
import { bare, digestOf, sameCall } from "../src/hidden"
import { sha } from "../src/store"
import { startStand, type Inner } from "./stand"

/** What the handler was given, so that it is seen that the value still arrives. */
const opened: string[] = []
let s: Inner
beforeAll(async () => { s = await startStand({ more: { "backups.open_keys": { run: async ({ word }: { word: string }) => { opened.push(word); return { open: true } } } } }) }, 60_000)
afterAll(() => s.stop())

/** The files in the factory's folder that have these bytes in them. */
const holds = (value: string): string[] => readdirSync(s.home, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)).filter(file => readFileSync(file).includes(value)).map(file => file.slice(s.home.length + 1))
const key = (): string => crypto.randomUUID()
const open = (word: string, with_ = key()): Promise<Answer> => s.api.call(s.caller("owner"), "backups.open_keys", { word }, { key: with_ })
async function asked(word: string, with_?: string): Promise<Ask> {
  const answer = await open(word, with_)
  if (answer.got !== "ask") throw new Error(JSON.stringify(answer))
  return answer.ask
}
const answerTo = (ask: Ask, yes = true) => ({ ask: ask.code, seen: ask.seen, yes, ...(yes ? { proof: { kind: "word" as const, answer: s.word } } : {}) })
const settle = (ask: Ask, yes = true, with_ = key()): Promise<Answer> => s.api.call(s.caller("owner"), "asks.settle", answerTo(ask, yes), { key: with_ })
const read = async (ask: Ask): Promise<string> => JSON.stringify([await s.api.call(s.caller("owner"), "asks.get", { ask: ask.id }), await s.api.call(s.caller("owner"), "asks.list", { state: "all" })])
/** The value itself, and every digest without a key that the service would have made of it. */
function nowhere(word: string): void {
  const input = { word }
  for (const value of [word, digest(input), digest(["backups.open_keys", input]), digest(["backups.open_keys", input, null])]) expect([value, holds(value)]).toEqual([value, []])
}

test("while the request waits, the value is on no disk and in no answer", async () => {
  const word = "q4tz-m8ke-2hvn-w7pa-c3xd-9ruf", ask = await asked(word)
  // The look at the files finds what is there.
  expect(holds(ask.id)).toContain(join("service", "api.db-wal"))
  expect(ask.input).toEqual({})
  expect(JSON.stringify(ask) + await read(ask)).not.toContain(word)
  nowhere(word)
  expect(opened).not.toContain(word)
  await settle(ask, false)
})

test("after a yes it was done with the value, and neither the value nor the proof is kept", async () => {
  const word = "b2hs-k9we-6qmt-r3vc-n8xa-5jdf", ask = await asked(word), with_ = key(), proved = answerTo(ask)
  const first = await settle(ask, true, with_)
  expect(first).toMatchObject({ got: "data", data: { state: "yes", carried: "done" } })
  expect(opened.at(-1)).toBe(word)
  const again = await settle(ask, true, with_)
  expect(again).toMatchObject({ got: "data", data: { state: "yes" } })
  expect(JSON.stringify([first, again]) + await read(ask)).not.toContain(word)
  nowhere(word)
  expect(holds(s.word)).toEqual([])
  // A word is short enough to be found by trying, so no digest without a key is made of it either.
  expect(holds(digest(["asks.settle", proved, null]))).toEqual([])
})

test("after a no nothing was done, and the value is kept nowhere", async () => {
  const word = "z7pd-c4ku-8rmw-e2ht-y6ga-3nvs", ask = await asked(word)
  expect(await settle(ask, false)).toMatchObject({ got: "data", data: { state: "no" } })
  expect(await settle(ask)).toMatchObject({ got: "problem", problem: { code: "settled" } })
  expect(opened).not.toContain(word)
  nowhere(word)
})

test("another value is another request, and each yes carries its own", async () => {
  const [one, two] = ["h3ke-v9wd-4tqa-m7cs-p2xn-8rfg", "w8ra-n5pc-3jdu-k6vy-b9me-2thq"], a = await asked(one), b = await asked(two)
  expect(b.id).not.toBe(a.id)
  expect((await asked(one)).id).toBe(a.id)
  await settle(b)
  expect(opened.at(-1)).toBe(two)
  await settle(a)
  expect(opened.at(-1)).toBe(one)
  nowhere(one)
  nowhere(two)
})

test("a key that was used for one value is not used for another", async () => {
  const with_ = key(), ask = await asked("s6nf-q2md-9wkt-h4pe-v7ca-8ubx", with_)
  expect(await open("s6nf-q2md-9wkt-h4pe-v7ca-8uby", with_)).toMatchObject({ got: "problem", problem: { code: "key-used" } })
  expect(await open("s6nf-q2md-9wkt-h4pe-v7ca-8ubx", with_)).toMatchObject({ got: "ask", ask: { id: ask.id } })
  await settle(ask, false)
})

test("after a start the value is gone: a yes does nothing and says to ask again", async () => {
  const word = "f5mc-t8ya-2bqk-x9ne-d4rw-7hpj", ask = await asked(word), done = await asked("j9wq-e3hb-7nxm-u5kd-a2fy-6stc"), with_ = key(), before = answerTo(done)
  await s.api.call(s.caller("owner"), "asks.settle", before, { key: with_ })
  const count = opened.length
  await s.again()
  const answer = await settle(ask)
  expect(answer).toMatchObject({ got: "problem", problem: { code: "changed", detail: expect.stringContaining("Ask again") } })
  expect(opened).toHaveLength(count)
  expect(await s.api.call(s.caller("owner"), "asks.get", { ask: ask.id })).toMatchObject({ got: "data", data: { state: "stale" } })
  nowhere(word)
  // A call that was answered before the start is answered the same with its key, also when it had a secret.
  expect(await s.api.call(s.caller("owner"), "asks.settle", before, { key: with_ })).toMatchObject({ got: "data", data: { state: "yes", id: done.id } })
  expect(opened).toHaveLength(count)
  const anew = await asked(word)
  expect(anew.id).not.toBe(ask.id)
  await settle(anew)
  expect(opened.at(-1)).toBe(word)
  nowhere(word)
})

test("several calls in one keep neither a secret of a step nor what a step shows once", async () => {
  const proof = "Zq7".repeat(15), made = await s.api.call({ kind: "nobody", here: true, surface: "command" }, "programs.request", { kind: "script", says: "A script", check: sha(proof) }, { key: key() })
  if (made.got !== "data") throw new Error(JSON.stringify(made))
  const ask = made.data as Ask
  await s.settle(ask.code)
  const input = { calls: [{ call: "programs.fetch", input: { ask: ask.code, proof } }] }, answer = await s.api.call(s.caller("owner"), "calls.run", input, { key: key() })
  const token = (answer as { data: { results: { data: { token: string } }[] } }).data.results[0]!.data.token
  expect(token).toStartWith("dcp_")
  for (const value of [token, proof, digest(["calls.run", input, null])]) expect([value, holds(value)]).toEqual([value, []])
})

test("secrets are found however deep they lie", () => {
  const schema = thing({ own: secret("A."), list: list("B.", thing({ name: text("C."), keys: list("D.", secret("E.")) })), by: names("F.", secret("G.")), or: maybe(thing({ in: secret("H."), out: text("I.") })) })
  expect(bare(schema, { own: "a", list: [{ name: "n", keys: ["b", "c"] }], by: { x: "d" }, or: { in: "e", out: "f" } })).toEqual({ list: [{ name: "n", keys: [null, null] }], by: {}, or: { out: "f" } })
  // Without a secret a digest is the plain one, so keys that were kept before stay good.
  expect(digestOf("goals.list", { project: "a" })).toBe(digest(["goals.list", { project: "a" }]))
  const of = (word?: string): string => digestOf("secrets.sign_in", { connector: "a", ...(word === undefined ? {} : { back: word }) }, null)
  expect([sameCall(of("x"), of("x")), sameCall(of("x"), of("y")), sameCall(of("x"), of()), sameCall(of(), of("x"))]).toEqual([true, false, false, false])
})
