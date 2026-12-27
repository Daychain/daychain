// The key of the vault in a real Keychain. The keychain is made for the test and
// removed again. It is not in the list of whoever runs this: macOS keeps that list
// below the home folder, and the programs here get another one.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ownProgram } from "../src/keyplace"
import { inFolder } from "./traces"

const mac = process.platform === "darwin", home = mac ? realpathSync(mkdtempSync(join(tmpdir(), "daychain-keychain-"))) : "", file = join(home, "Library/Keychains/made-for-the-test.keychain-db")
const value = `made-up/${randomBytes(15).toString("base64")}`
const env = { HOME: home, PATH: "/usr/bin:/bin" }
const security = (...words: string[]): string => { const done = Bun.spawnSync(["/usr/bin/security", ...words], { env }); if (!done.success) throw new Error(done.stderr.toString()); return done.stdout.toString() }
const ownList = (): string => (mac ? Bun.spawnSync(["/usr/bin/security", "list-keychains"]).stdout.toString() + Bun.spawnSync(["/usr/bin/security", "default-keychain"]).stdout.toString() : "")
const listBefore = ownList()

beforeAll(() => {
  if (!mac) return
  for (const folder of ["Library/Keychains", "Library/Preferences"]) mkdirSync(join(home, folder), { recursive: true })
  security("create-keychain", "-p", "made-up", file)
  security("list-keychains", "-s", file)
  security("default-keychain", "-s", file)
  security("set-keychain-settings", file)
  security("unlock-keychain", "-p", "made-up", file)
})
afterAll(() => { if (mac) { security("delete-keychain", file); rmSync(home, { recursive: true, force: true }) } })
const start = (...words: string[]): { before: object; now: object; right: boolean } => {
  const done = Bun.spawnSync([process.execPath, join(import.meta.dir, "keychain-program.ts"), ...words], { env, stdin: Buffer.from(value) })
  if (!done.success) throw new Error(done.stderr.toString())
  return JSON.parse(done.stdout.toString())
}

test.skipIf(!mac)("the key is made once, is there after a restart, can be changed, and is in no file", () => {
  expect(start()).toMatchObject({ before: { state: "new", key: "keychain" }, now: { state: "open", secrets: 1 }, right: true })
  expect(start("new-key")).toMatchObject({ before: { state: "open", secrets: 1 }, right: true })
  expect(start()).toMatchObject({ before: { state: "open", secrets: 1 }, right: true })
  expect(readdirSync(join(home, "vault")).filter(name => name.startsWith("vault"))).not.toContain("vault.key")
  expect(inFolder(home, { value })).toEqual([])
})

const cc = mac ? Bun.which("cc") : null
test.skipIf(!cc)("another program of the same user finds the item and does not get the key", () => {
  if (!existsSync(join(home, "vault"))) start()
  writeFileSync(join(home, "other.c"), `
#include <Security/Security.h>
#include <stdio.h>
#include <string.h>
int main(int n, char **a) {
  SecKeychainSetUserInteractionAllowed(false);
  SecKeychainRef keychain; SecKeychainItemRef item = 0; UInt32 bytes = 0; void *value = 0;
  int opened = SecKeychainOpen(a[1], &keychain) || SecKeychainUnlock(keychain, 7, "made-up", true);
  int found = SecKeychainFindGenericPassword(keychain, strlen(a[2]), a[2], strlen(a[3]), a[3], 0, 0, &item);
  int read = SecKeychainFindGenericPassword(keychain, strlen(a[2]), a[2], strlen(a[3]), a[3], &bytes, &value, 0);
  printf("opened %d, found %d, read %d, bytes %u", opened, found, read, (unsigned)bytes);
}`)
  expect(Bun.spawnSync([cc!, "-w", "-o", join(home, "other"), join(home, "other.c"), "-framework", "Security", "-framework", "CoreFoundation"], { env }).exitCode).toBe(0)
  // -25293: it may not. The item itself is found, so this is about the right one.
  expect(Bun.spawnSync([join(home, "other"), file, "Daychain", `Key of the vault in ${join(home, "vault")}`], { env }).stdout.toString()).toBe("opened 0, found 0, read -25293, bytes 0")
})

test.skipIf(!mac)("the list of keychains of whoever runs this is the same as before", () => { expect(ownList()).toBe(listBefore) })

test("a program that is not made and signed as Daychain does not use the Keychain", () => {
  // Every script that Bun runs could read what this one has put there.
  expect(ownProgram()).toBe(false)
  expect(ownProgram("/bin/ls", "/$bunfs/root/daychain")).toBe(false)
})
