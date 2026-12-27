// Reads a folder as data: every file once, into memory. Nothing is followed, run
// or trusted. A tree, a shared source and the box all come through here.

import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync } from "node:fs"
import { join } from "node:path"
import { sha256 } from "../../engine/src/text"
import type { Digest, Value } from "./contract"
import { flat, HIDDEN, hides, quote } from "./text"

/** Contents by path. Paths use "/" and are relative to the folder. */
export type Files = Map<string, Uint8Array>

/** Settings, prompts and SKILL.md. */
export const TEXT_BYTES = 64 * 1024
const MOST_FILES = 5_000
const MOST_BYTES = 32 * 1024 * 1024
/** Files of the system and of git that are never part of a factory, also when a folder has such a name. */
export const passedOver = (path: string): boolean => path.split("/").some(part => [".git", ".DS_Store", "Icon\r"].includes(part))

/** A folder that cannot be read as a tree or a shared source. `file` is null when it is about the folder. */
export class FilesFault extends Error {
  constructor(readonly file: string | null, message: string, readonly fix: string) { super(message) }
}
export const linkFault = (file: string | null): FilesFault => new FilesFault(file, "is a link", "Put the file itself there. Links are not followed, because they can point anywhere on this machine")

/** Throws a FilesFault. Without the folder it gives no files. */
export function readFolder(root: string): Files {
  const files: Files = new Map(), count = counter()
  const top = lstatSync(root, { throwIfNoEntry: false })
  if (top?.isSymbolicLink()) throw linkFault(null)
  const walk = (folder: string): void => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = folder ? `${folder}/${entry.name}` : entry.name
      if (passedOver(entry.name)) continue
      if (hides(entry.name) || flat(entry.name) !== entry.name) throw new FilesFault(null, `has a file whose name does not show what it is: ${quote(path)}`, "Give it a name in plain letters, or take it out")
      if (entry.isSymbolicLink()) throw linkFault(path)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) { const bytes = readPlain(join(root, path), path); count(path, bytes.length); files.set(path, bytes) }
      else throw new FilesFault(path, "is not an ordinary file", "Take it out of this folder")
    }
  }
  if (top) walk("")
  return files
}

/** Stops before a folder can fill the memory. */
export function counter(): (path: string, size: number) => void {
  let files = 0, total = 0
  return (path, size) => {
    if (++files > MOST_FILES || (total += size) > MOST_BYTES) throw new FilesFault(path, "is one file too many: a factory may have 5,000 files and 32 MB", "Keep the factory in a folder of its own, without the product or its build")
  }
}

/** Reads a file without following a link, also when it became one a moment ago. */
export function readPlain(path: string, name: string): Uint8Array {
  let file: number
  try { file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ELOOP") throw linkFault(name)
    throw error
  }
  try {
    const { size } = fstatSync(file)
    if (!fstatSync(file).isFile()) throw new FilesFault(name, "is not an ordinary file", "Take it out of this folder")
    if (size > MOST_BYTES) throw new FilesFault(name, "is larger than 32 MB", "Take it out of this folder")
    const bytes = new Uint8Array(size)
    let done = 0
    for (let got = -1; got !== 0 && done < size; done += got) got = readSync(file, bytes, done, size - done, done)
    return bytes.subarray(0, done)
  } finally { closeSync(file) }
}

export const digest = (content: string | Uint8Array): Digest => `sha256:${sha256(content)}`

/** Over the names and contents of all files, whatever order they come in. */
export function folderDigest(files: Files): Digest {
  const hash = new Bun.CryptoHasher("sha256")
  for (const [path, bytes] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) hash.update(`${Buffer.byteLength(path)} ${bytes.length}\n${path}\n`).update(bytes)
  return `sha256:${hash.digest("hex")}`
}

/** The same text for the same value, whatever order its names are in. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (typeof value !== "object" || value === null) return JSON.stringify(value) ?? "null"
  return `{${Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`
}
export const valueDigest = (value: unknown): Digest => digest(canonical(value))
export const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b)
/** A plain copy that shares nothing with what it came from. */
export const plain = (value: unknown): Value => JSON.parse(JSON.stringify(value ?? null))

/** The line of the first hidden character, or null. */
export function hiddenLine(text: string): number | null {
  const at = text.search(HIDDEN)
  return at < 0 ? null : text.slice(0, at).split("\n").length
}

/** The text of a file with plain line ends, or null when it is not text. */
export function textOf(bytes: Uint8Array): string | null {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r\n?/g, "\n") } catch { return null }
}
