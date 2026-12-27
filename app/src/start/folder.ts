// What of a folder goes along when a page brings it to the factory: what belongs to the work, and never a key. What git
// leaves out is left out here as well, so what others made (node_modules) and what is built stays where it is.

import type { Piece } from "./bundle"

/** What the browser gives for a chosen folder: each file with its way from the folder on. */
export type Found = { name: string; pieces: Piece[]; bytes: number; /** Files that look like a key or a password. They never go along. */ keys: string[]; /** How many stay for another reason. */ left: number; /** It was under git, and what git knew about it was read. */ git: boolean; /** The largest files, for when it is too much. */ largest: { path: string; bytes: number }[] }

/** More than this is no work of a person but data, and a page would hold all of it. The factory takes 512 MB. */
export const MOST_BYTES = 200_000_000
export const MOST_FILES = 20_000

/** Made by programs, in every project, also when nobody wrote it down. */
const MADE = /(?:^|\/)(?:\.git|\.hg|\.svn|\.DS_Store|Thumbs\.db|node_modules|bower_components|__pycache__|\.venv|venv|\.tox|\.mypy_cache|\.pytest_cache|\.gradle|\.next|\.nuxt|\.svelte-kit|\.turbo|\.parcel-cache|DerivedData|\.terraform)(?:\/|$)/
/** Where keys usually are. An example without the values is no key. */
const KEY = /(?:^|\/)(?:\.env(?:\.(?!example$|sample$|template$|dist$)[^/]*)?|\.netrc|\.pypirc|\.pgpass|id_(?:rsa|dsa|ecdsa|ed25519)|[^/]*\.(?:pem|p12|pfx|keystore|jks|ppk|kdbx)|credentials\.json|service-account[^/]*\.json)$/i

/** It has settings that belong to the work, and sometimes the key to a shop for packages. */
const holdsKey = async (path: string, file: Blob): Promise<boolean> => KEY.test(path) || (/(?:^|\/)\.npmrc$/.test(path) && /_auth|_password/i.test(await file.slice(0, 100_000).text()))

const isLetters = (code: number): boolean => code >= 0x20 && code !== 0x7f

/** One line of a `.gitignore` as a test of a path. Null for an empty line and a note. */
function ruleOf(line: string, under: string): { test: (path: string, isFolder: boolean) => boolean; not: boolean } | null {
  let words = line.replace(/\r$/, "").replace(/(?<!\\)\s+$/, "")
  if (!words || words.startsWith("#")) return null
  const not = words.startsWith("!")
  if (not) words = words.slice(1)
  const only = words.endsWith("/")
  if (only) words = words.slice(0, -1)
  const fixed = words.includes("/")
  words = words.replace(/^\//, "")
  let made = ""
  for (let i = 0; i < words.length; i++) {
    const letter = words[i]!
    if (letter === "*" && words[i + 1] === "*") {
      const alone = (i === 0 || words[i - 1] === "/") && (i + 2 === words.length || words[i + 2] === "/")
      if (alone && words[i + 2] === "/") ((made += "(?:.*/)?"), (i += 2))
      else ((made += ".*"), i++)
    } else if (letter === "*") made += "[^/]*"
    else if (letter === "?") made += "[^/]"
    else if (letter === "[" && words.indexOf("]", i + 2) > 0) {
      const end = words.indexOf("]", i + 2)
      made += `[${words.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\")}]`
      i = end
    } else made += (letter === "\\" && i + 1 < words.length ? words[++i]! : letter).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  }
  let form: RegExp
  try {
    form = new RegExp(`^${fixed ? "" : "(?:.*/)?"}${made}$`)
  } catch {
    // A line that nobody can read says nothing, as with git.
    return null
  }
  return { not, test: (path, isFolder) => (!only || isFolder) && path.startsWith(under) && form.test(path.slice(under.length)) }
}

/** The rules of all `.gitignore` files. A folder that is left out takes everything in it along. */
function leaves(files: readonly { under: string; text: string }[]): (path: string) => boolean {
  const rules = [...files].sort((a, b) => a.under.length - b.under.length).flatMap(({ under, text }) => text.split("\n").flatMap((line) => ruleOf(line, under) ?? []))
  const known = new Map<string, boolean>()
  const out = (path: string, isFolder: boolean): boolean => {
    let left = false
    for (const rule of rules) if (left === rule.not && rule.test(path, isFolder)) left = !rule.not
    return left
  }
  const folderOut = (path: string): boolean => {
    if (!path) return false
    let is = known.get(path)
    if (is === undefined) known.set(path, (is = folderOut(path.slice(0, Math.max(0, path.lastIndexOf("/")))) || out(path, true)))
    return is
  }
  return (path) => folderOut(path.slice(0, Math.max(0, path.lastIndexOf("/")))) || out(path, false)
}

/** What git keeps of the folder, by its own list, and which of it can be started. Null when it cannot be read: then the rules alone decide. */
export function tracked(bytes: Uint8Array): Map<string, "file" | "runs" | "other"> | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 12 || view.getUint32(0) !== 0x44495243) return null
  const version = view.getUint32(4)
  const count = view.getUint32(8)
  if (version !== 2 && version !== 3) return null
  const found = new Map<string, "file" | "runs" | "other">()
  let at = 12
  for (let i = 0; i < count; i++) {
    if (at + 62 > bytes.length) return null
    const mode = view.getUint32(at + 24)
    const flags = view.getUint16(at + 60)
    const from = at + 62 + (version === 3 && flags & 0x4000 ? 2 : 0)
    const end = bytes.indexOf(0, from)
    if (end < 0) return null
    const path = new TextDecoder().decode(bytes.subarray(from, end))
    // Another kind of git writes longer sums, and then this is no name at all.
    if (!path || ![...path].every((letter) => isLetters(letter.codePointAt(0)!))) return null
    found.set(path, mode === 0o100644 ? "file" : mode === 0o100755 ? "runs" : "other")
    at += Math.ceil((end + 1 - at) / 8) * 8
  }
  return found
}

type Given = { file: File; path: string }

/** Looks through a chosen folder. Nothing leaves this computer by it. */
export async function look(files: Iterable<File>): Promise<Found | null> {
  const given: Given[] = []
  let name = ""
  for (const file of files) {
    const way = (file.webkitRelativePath || file.name).split("/")
    name ||= way.length > 1 ? way[0]! : ""
    // The Mac writes some letters in two parts, and git in one.
    const path = way.slice(way.length > 1 ? 1 : 0).join("/").normalize("NFC")
    if (path) given.push({ file, path })
  }
  if (!given.length) return null

  const index = given.find(({ path }) => path === ".git/index")
  const listed = index && index.file.size < 50_000_000 ? tracked(new Uint8Array(await index.file.arrayBuffer())) : null
  const mine = given.filter(({ path }) => !MADE.test(path) || (listed?.has(path) ?? false))
  const rules = await Promise.all(mine.filter(({ path, file }) => /(?:^|\/)\.gitignore$/.test(path) && file.size < 1_000_000).map(async ({ path, file }) => ({ under: path.slice(0, -".gitignore".length), text: await file.text() })))
  const isOut = leaves(rules)

  const pieces: Piece[] = []
  const keys: string[] = []
  const inGit = given.filter(({ path }) => path.startsWith(".git/")).length
  for (const { file, path } of mine) {
    const known = listed?.get(path)
    if (await holdsKey(path, file)) keys.push(path)
    // A link to somewhere else comes as what it leads to. It is no file of this folder.
    else if (known === "other") continue
    else if (known || !isOut(path)) pieces.push({ path, file, ...(known === "runs" ? { runs: true } : {}) })
  }
  pieces.sort((a, b) => (a.path < b.path ? -1 : 1))
  const bytes = pieces.reduce((sum, { file }) => sum + file.size, 0)
  const largest = [...pieces].sort((a, b) => b.file.size - a.file.size).slice(0, 3).map(({ path, file }) => ({ path, bytes: file.size }))
  return { name, pieces, bytes, keys, left: given.length - inGit - pieces.length - keys.length, git: inGit > 0, largest }
}

/** "garden-shop" as a person writes it: "Garden shop". */
export function nameFrom(folder: string): string {
  const words = folder.replace(/\.git$/i, "").replace(/[-_.\s]+/g, " ").trim().slice(0, 60)
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : ""
}

/** "3.1 MB", as the Mac counts. */
export const sizeOf = (bytes: number): string => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`)
