// Where the one key of the vault's file is. Three places behind one small
// interface, and the choice between them for the machine we are on.

import { chmodSync, existsSync, linkSync, rmSync } from "node:fs"
import { randomBytes, timingSafeEqual } from "node:crypto"
import { join } from "node:path"
import type { KeyPlace } from "../contract"
import { VaultFault } from "./fault"
import { bytesOf, KEY_BYTES, writeWhole } from "./sealed"

const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && timingSafeEqual(a, b)
const whole = (key: Buffer | null, where: string): Buffer | null => {
  if (key && key.length !== KEY_BYTES) throw new VaultFault(`The key of the vault in ${where} is damaged: it has ${key.length} bytes and not ${KEY_BYTES}. Put it back from where it came.`)
  return key
}
const taken = (): never => { throw new VaultFault("Another program has made a key for the vault at the same moment. Try it again.") }

/** The part of Bun.secrets that is used. It keeps an item so that only the program that made it can read it. */
export type Items = { get(at: { service: string; name: string }): Promise<string | null>; set(item: { service: string; name: string; value: string }): Promise<void> }

/** One item in the Keychain. Only worth something in a program that is signed as Daychain: see ownProgram(). */
export function keychain(folder: string, items: Items = Bun.secrets): KeyPlace {
  // The folder is in the name, so a second vault on this Mac has a key of its own.
  const at = { service: "Daychain", name: `Key of the vault in ${folder}` }
  const read = async (): Promise<Buffer | null> => {
    const text = await items.get(at).catch((error: { code?: string }) => { throw new VaultFault(`The Keychain did not give the key of the vault (${error.code ?? "no reason"}). Unlock this Mac, then start Daychain again.`) })
    return text === null ? null : whole(Buffer.from(text, "base64"), "the Keychain")
  }
  return {
    kind: "keychain",
    read,
    async write(key, instead) {
      const there = await read()
      if (there && !(instead && same(there, instead))) taken()
      await items.set({ ...at, value: Buffer.from(key).toString("base64") })
    },
  }
}

/**
 * A credential that systemd hands to this one service: 32 bytes with the name vault.key. To change it, the administrator gives
 * the new one under that name and the one from before as vault.key.old, for one start.
 */
export function systemd(folder: string): KeyPlace {
  const read = async (name: string): Promise<Buffer | null> => whole(bytesOf(join(folder, name)), name)
  return {
    kind: "systemd",
    read: () => read("vault.key"),
    old: () => read("vault.key.old"),
    write: async () => { throw new VaultFault("On this server systemd gives the key of the vault, so only its administrator can make or change it.") },
  }
}

/** A file next to the vault that only this user can read. */
export function privateFile(folder: string): KeyPlace {
  const file = join(folder, "vault.key")
  const read = async (): Promise<Buffer | null> => {
    const key = bytesOf(file)
    if (key) chmodSync(file, 0o600)
    return whole(key, file)
  }
  return {
    kind: "private_file",
    read,
    async write(key, instead) {
      const there = await read()
      if (there) return instead && same(there, instead) ? writeWhole(file, key) : taken()
      // A link fails when the name is taken by now. Moving a file there would not.
      const beside = join(folder, `vault.key.${randomBytes(6).toString("hex")}`)
      try {
        writeWhole(beside, key)
        linkSync(beside, file)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") taken()
        throw error
      } finally { rmSync(beside, { force: true }) }
    },
  }
}

/** The key moves from a private file to a better place: the next opening writes the vault again and removes the file. */
function movingFrom(folder: string, to: KeyPlace): KeyPlace {
  const before = privateFile(folder)
  return {
    ...to,
    old: async () => (await to.old?.()) ?? (await before.read()),
    async dropOld() { await to.dropOld?.(); rmSync(join(folder, "vault.key"), { force: true }) },
  }
}

/**
 * True for a program of our own that Apple can tell apart from others: made into one file, and signed by a developer.
 * A script that Bun runs is not: its items could be read by every other script that Bun runs.
 */
export function ownProgram(program = process.execPath, main = Bun.main): boolean {
  if (process.platform !== "darwin" || !main.startsWith("/$bunfs/")) return false
  const ask = (...words: string[]) => Bun.spawnSync(["/usr/bin/codesign", ...words, program], { stdin: "ignore", stdout: "ignore", stderr: "pipe", env: {} })
  const team = /^TeamIdentifier=(.+)$/m.exec(ask("--display", "--verbose=2").stderr.toString())?.[1]
  return team !== undefined && team !== "not set" && ask("--verify", "--strict").success
}

/** The best place that this machine and this program have. */
export function keyPlaceHere(folder: string, env: Record<string, string | undefined> = process.env): KeyPlace {
  const given = env["CREDENTIALS_DIRECTORY"]
  if (given && existsSync(join(given, "vault.key"))) return movingFrom(folder, systemd(given))
  return ownProgram() ? movingFrom(folder, keychain(folder)) : privateFile(folder)
}

export const protection: Record<KeyPlace["kind"], string> = {
  keychain: "The secrets are encrypted. The key is in the Keychain of this Mac, and only Daychain can read it.",
  systemd: "The secrets are encrypted. The key is given by systemd to this service alone.",
  private_file: "The secrets are encrypted, but the key is in a file next to them that every program of this user can read. That protects a backup and not this machine.",
}

/** The files that a backup takes. Never the key. */
export const forBackup = ["vault.sealed", "vault-record.db"] as const
