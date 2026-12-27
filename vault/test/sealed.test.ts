import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { SealedContent } from "../contract"
import { privateFile, systemd } from "../src/keyplace"
import { bytesOf, newKeyBytes, open, seal, writeWhole } from "../src/sealed"

const folder = mkdtempSync(join(tmpdir(), "daychain-sealed-"))
afterAll(() => rmSync(folder, { recursive: true }))
const content: SealedContent = { version: 1, secrets: [{ id: "sec_1", name: "LINEAR", kind: "key", owner: { kind: "machine" }, purpose: "Issues.", place: { in: "file" }, hosts: ["mcp.linear.example"], factories: ["shop"], madeAt: 1, valueAt: 1, endsAt: null, value: "made-up-value-1", signIn: null }] }

test("the file opens with its key and shows nothing without it", () => {
  const key = newKeyBytes(), bytes = seal(content, key)
  expect(open(bytes, key)).toEqual(content)
  expect(open(bytes, newKeyBytes())).toBeNull()
  expect(bytes.subarray(0, 8).toString()).toBe("DCVAULT1")
  for (const word of ["LINEAR", "linear.example", "made-up", "Issues", "secrets"]) expect(bytes.includes(word)).toBe(false)
  // The same content never looks the same twice.
  expect(seal(content, key).equals(bytes)).toBe(false)
})

test("a file in which any byte was changed, or that was cut, does not open", () => {
  const key = newKeyBytes(), bytes = seal(content, key)
  for (let at = 0; at < bytes.length; at++) { const changed = Buffer.from(bytes); changed[at]! ^= 1; expect(open(changed, key)).toBeNull() }
  for (const length of [0, 7, 8, 20, 36, bytes.length - 1]) expect(open(bytes.subarray(0, length), key)).toBeNull()
})

test("the file is written whole, for this user only, and leaves nothing beside it", () => {
  const file = join(folder, "a"), was = process.umask(0)
  try { writeWhole(file, Buffer.from("one")); writeWhole(file, Buffer.from("two")) } finally { process.umask(was) }
  expect(bytesOf(file)!.toString()).toBe("two")
  expect(statSync(file).mode & 0o777).toBe(0o600)
  expect(readdirSync(folder)).toEqual(["a"])
  expect(() => writeWhole(join(folder, "no/such/folder"), Buffer.from("x"))).toThrow()
})

test("a private key file is made once, and is not taken away from another program", async () => {
  const place = privateFile(folder), first = newKeyBytes(), second = newKeyBytes()
  expect(await place.read()).toBeNull()
  await place.write(first)
  expect(statSync(join(folder, "vault.key")).mode & 0o777).toBe(0o600)
  await expect(place.write(second)).rejects.toThrow("at the same moment")
  await expect(place.write(second, second)).rejects.toThrow("at the same moment")
  await place.write(second, first)
  expect(Buffer.from((await place.read())!).equals(Buffer.from(second))).toBe(true)
  expect(readdirSync(folder).sort()).toEqual(["a", "vault.key"])
})

test("a key from systemd is only read, and one with the wrong size is named", async () => {
  const given = mkdtempSync(join(folder, "given-")), place = systemd(given)
  expect(await place.read()).toBeNull()
  await expect(place.write(newKeyBytes())).rejects.toThrow("only its administrator")
  writeWhole(join(given, "vault.key"), Buffer.from("too short"))
  await expect(place.read()).rejects.toThrow("9 bytes and not 32")
})
