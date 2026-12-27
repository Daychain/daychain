// Packing: what comes out of a stranger's work folder, and what is stopped.

import { describe, expect, test } from "bun:test"
import { type Entry, holdsValue, readTar, sweep, writeEntry } from "../src/pack"

const file = (path: string, body = "x", more: Partial<Entry> = {}): Entry => ({ path, kind: "file", run: false, to: "", body: Buffer.from(body), ...more })
async function* pieces(entries: Entry[], size = 700, change = (all: Buffer) => all) { const all = change(Buffer.concat([...entries.flatMap(entry => [...writeEntry(entry, "")]), Buffer.alloc(1024)])); for (let at = 0; at < all.length; at += size) yield all.subarray(at, at + size) }
const read = async (source: AsyncIterable<Uint8Array>) => { const all: Entry[] = []; for await (const entry of readTar(source)) all.push(entry); return all }
/** Writes something else into the first header and makes its sum right again. */
const header = (at: number, text: string) => (all: Buffer) => { const copy = Buffer.from(all); copy.write(text, at, "latin1"); copy.write("        ", 148, "latin1"); copy.write(`${copy.subarray(0, 512).reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0")}\0 `, 148, "latin1"); return copy }

test("what is written can be read, also long and unusual names", async () => {
  const entries = [file("a.txt", "hello"), file(`${"deep/".repeat(40)}end é.txt`, "far"), file("run.sh", "#!", { run: true }), { path: "folder", kind: "folder", run: true, to: "", body: Buffer.alloc(0) } satisfies Entry, { path: "link", kind: "link", run: true, to: "a.txt", body: Buffer.alloc(0) } satisfies Entry, file("big", "y".repeat(5000))]
  for (const size of [1, 700, 100_000]) expect(await read(pieces(entries, size))).toEqual(entries)
})
test("the same files give the same bytes", async () => {
  const once = async () => { const parts: Uint8Array[] = []; for await (const part of pieces([file("a"), file("b", "2")])) parts.push(part); return Bun.hash(Buffer.concat(parts)) }
  expect(await once()).toBe(await once())
})
test("a way out of the folder, a device and a shared file are refused", async () => {
  expect(read(pieces([file("aa/bb/cc")], 700, header(0, "../../x\0")))).rejects.toThrow("leads out of its folder")
  expect(read(pieces([file("abcdefg")], 700, header(0, "/etc/xx\0")))).rejects.toThrow("leads out of its folder")
  expect(read(pieces([file("dev")], 700, header(156, "3")))).rejects.toThrow("neither a file nor a link")
  expect(read(pieces([file("hard")], 700, header(156, "1")))).rejects.toThrow("hard links")
  expect(read(pieces([file("a", "x".repeat(2000))], 700, all => all.subarray(0, 900)))).rejects.toThrow("did not arrive whole")
})

describe("searching", () => {
  // Put together here, so that no search for keys finds this file.
  const key = `ghp_${"a1B2".repeat(9)}`, look = sweep(["the-secret-of-the-vault", "short"])
  test.each([".git/config", "sub/.git/HEAD", ".env", ".env.local", "keys/server.pem", ".npmrc", ".ssh/config", "id_ed25519"])("%s stays out", path => expect(look(file(path)).leave).toBe(true))
  test.each([".env.example", "src/environment.ts", "node_modules/thing/test/server.pem", "gitignore"])("%s is packed", path => expect(look(file(path))).toEqual({ leave: false, found: null }))
  test("a value of the vault stops it, wherever it is, and is not repeated", () => {
    for (const path of ["config.js", "node_modules/thing/index.js"]) { const { found } = look(file(path, "x=the-secret-of-the-vault;")); expect(found).toContain(`a secret of your vault in ${path}`); expect(found).not.toContain("the-secret") }
    expect(look(file("a.bin", Buffer.from("the-secret-of-the-vault").toString("base64"))).found).toContain("a secret of your vault")
  })
  test("a value of the vault is also found in commands and settings", () => {
    const holds = holdsValue(["the-secret-of-the-vault", "short"])
    expect([holds({ services: [{ command: ["run", "--with=the-secret-of-the-vault"] }] }), holds({ A: Buffer.from("the-secret-of-the-vault").toString("base64") }), holds({ command: ["run", "short"] })]).toEqual([true, true, false])
  })
  test("something that looks like a key stops it", () => { const { found } = look(file("src/pay.js", `const key = "${key}"`)); expect(found).toContain("what looks like a key"); expect(found).not.toContain(key) })
  test("a link out of the folder is left out, one inside stays", () => {
    const link = (path: string, to: string) => look({ path, kind: "link", run: true, to, body: Buffer.alloc(0) }).leave
    expect([link("a", "/etc/passwd"), link("a/b", "../../x"), link("node_modules/.bin/tsc", "../typescript/bin/tsc")]).toEqual([true, true, false])
  })
})
