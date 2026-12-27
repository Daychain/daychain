import { expect, test } from "bun:test"
import { openLog } from "../src/log"
import type { LogLine } from "../src/parts"
import { openServiceDb } from "../src/projects/db"
import { openTroubles } from "../src/trouble"
import { testClock } from "./helpers"

// All of these are made up here. They only have the form of what they stand for.
const key = ["sk", "ant", "api03", "Zq8vN2kLwXy7RtPbC4mHs9JdFgA1eUo5"].join("-"), handed = "correct-horse-battery-staple"

function log(o: { kept?: number; hides?: () => ((text: string) => string) | null } = {}) {
  const clock = testClock(), db = openServiceDb(":memory:"), printed: LogLine[] = []
  return { clock, db, printed, log: openLog({ db, now: clock.now, print: line => void printed.push(line), ...o }) }
}

test("a value that was read somewhere is in no line afterwards, in no spelling", () => {
  const { log: it, printed, db } = log()
  it.hide(handed)
  it.add("info", "service", `plain ${handed}, in an address ${encodeURIComponent(`${handed}/`)}, as base64 ${Buffer.from(handed).toString("base64")}`)
  const all = JSON.stringify([it.read({ limit: 10 }), printed, db.query("SELECT * FROM line").all()])
  expect(all).not.toContain(handed)
  expect(all).not.toContain(Buffer.from(handed).toString("base64"))
  expect(all).toContain("plain ")
})

test("what looks like a secret is taken out although nobody named it", () => {
  const { log: it } = log()
  for (const line of [`the key ${key}`, "Authorization: Bearer abcdef.ghijkl", "password: hunter2222", "https://anna:geheim@forge.example.com/shop", "token=abcd1234efgh", '{"api_key":"abcd1234efgh"}', `run ${"aB3".repeat(14)}`, "-----BEGIN PRIVATE KEY-----\nMIIEv\n-----END PRIVATE KEY-----"]) it.add("info", "engine shop", line)
  const all = it.read({ limit: 100 }).items.map(({ line }) => line).join("\n")
  for (const secret of [key, "abcdef.ghijkl", "hunter2222", "geheim", "abcd1234efgh", "aB3aB3", "MIIEv"]) expect(all).not.toContain(secret)
  expect(all.match(/\[hidden\]/g)!.length).toBeGreaterThanOrEqual(8)
  // What helps to find a fault stays.
  it.add("info", "engine shop", "merged 4f1d2aa9c0b7e6d5f4a3b2c1d0e9f8a7b6c5d4e3 of https://forge.example.com/shop")
  expect(it.read({ limit: 1 }).items[0]!.line).toBe("merged 4f1d2aa9c0b7e6d5f4a3b2c1d0e9f8a7b6c5d4e3 of https://forge.example.com/shop")
})

test("the vault hides what it knows, and a line that cannot be cleaned is not kept", () => {
  let broken = false
  const { log: it } = log({ hides: () => text => { if (broken) throw new Error("closed"); return text.replaceAll("rosebud", "[hidden]") } })
  it.add("info", "service", "the word rosebud")
  broken = true
  it.add("info", "service", "again rosebud")
  expect(it.read({ limit: 2 }).items.map(({ line }) => line)).toEqual(["[This line could not be cleaned of secrets, so it is not shown.]", "the word [hidden]"])
})

test("lines are found by level, part and words, the newest first, part by part", () => {
  const { log: it, clock } = log()
  for (let n = 1; n <= 5; n++) { clock.advance(1_000); it.add(n === 3 ? "error" : n === 4 ? "warning" : "info", n % 2 ? "service" : "engine shop", `Line ${n}`) }
  expect(it.read({ limit: 10, level: "warning" }).items.map(({ line }) => line)).toEqual(["Line 4", "Line 3"])
  expect(it.read({ limit: 10, part: "engine shop" }).items.map(({ line }) => line)).toEqual(["Line 4", "Line 2"])
  expect(it.read({ limit: 10, find: "LINE 5" }).items).toHaveLength(1)
  const first = it.read({ limit: 2 }), second = it.read({ limit: 2, after: first.next! })
  expect([first, second].map(({ items }) => items.map(({ line }) => line))).toEqual([["Line 5", "Line 4"], ["Line 3", "Line 2"]])
  expect(it.read({ limit: 2, after: second.next! }).next).toBeNull()
})

test("one entry is one line that steers no terminal, and only the newest are kept", () => {
  const { log: it } = log({ kept: 100 })
  it.add("info", "service", "\x1b[31mred\x1b[0m\nsecond\r\nthird\u202e")
  expect(it.read({ limit: 1 }).items[0]!.line).toBe("red / second / third")
  for (let n = 0; n < 1_100; n++) it.add("info", "service", `n ${n}`)
  expect(it.read({ limit: 5_000 }).items.length).toBeLessThan(201)
})

test("one trouble is one line for as long as it lasts, and its beginning outlives a restart", () => {
  const { db, clock, log: it } = log(), open = () => openTroubles({ db, now: clock.now, clean: it.clean }), first = open(), heard: string[] = []
  first.follow(({ is, trouble }) => void heard.push(`${is} ${trouble.id}`))
  const trouble = { id: "engine:shop", kind: "engine-stopped" as const, project: "shop", what: "The engine has stopped.", next: "It is started again.", fix: null, fixes: "factory" as const }
  first.put(trouble)
  clock.advance(5_000)
  first.put(trouble)
  first.put({ ...trouble, what: "It has stopped twice." })
  first.put({ ...trouble, id: "vault", project: null, what: `The key ${key} is wrong.` })
  expect(first.list().map(({ id, since }) => [id, since - clock.start])).toEqual([["engine:shop", 0], ["vault", 5_000]])
  expect(first.list("shop")).toHaveLength(1)
  expect(JSON.stringify(first.list())).not.toContain(key)
  clock.advance(5_000)
  const second = open()
  // Nobody has found it again yet, so it is not said.
  expect(second.list()).toEqual([])
  second.put(trouble)
  expect(second.list()[0]!.since).toBe(clock.start)
  second.clear("engine:shop")
  second.put(trouble)
  expect(second.list()[0]!.since).toBe(clock.start + 10_000)
  expect(heard).toEqual(["began engine:shop", "changed engine:shop", "began vault"])
})
