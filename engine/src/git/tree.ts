// Reads a folder that came back from a Computer. Everything in it was written
// by a model or by code a model wrote, so nothing is followed, run or trusted.

import { createHash } from "node:crypto"
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readlinkSync, readSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { deflateSync } from "node:zlib"
import type { Scratch } from "./command"
import { collision, nameProblem, show } from "./names"

export class TreeError extends Error {}

export type Entry = { mode: string; id: string; size: number }

const MB = 1024 * 1024
/** Changed files above this do not belong in a repository. Unchanged ones may be any size. */
export const LARGEST_FILE = 20 * MB
export const LARGEST_CHANGE = 100 * MB
const MOST_ENTRIES = 200_000

/** Every file of a revision by path. */
export async function listTree(git: Scratch, revision: string): Promise<Map<string, Entry>> {
  const out = new Map<string, Entry>()
  for (const line of (await git.git(["ls-tree", "-r", "-z", "-l", "--full-tree", revision])).toString("utf8").split("\0")) {
    if (!line) continue
    const tab = line.indexOf("\t")
    const [mode, , id, size] = line.slice(0, tab).split(/ +/)
    out.set(line.slice(tab + 1), { mode: mode!, id: id!, size: Number(size) || 0 })
  }
  return out
}

const hasher = (format: "sha1" | "sha256", size: number) => createHash(format).update(`blob ${size}\0`)

/** Opens without following a link and without waiting on a pipe, then checks what was really opened. */
function openPlain(path: string, name: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  const stat = fstatSync(fd)
  if (stat.isFile()) return { fd, size: stat.size }
  closeSync(fd)
  throw new TreeError(`${show(name)} is not an ordinary file.`)
}

function hashFile(path: string, name: string, format: "sha1" | "sha256"): string {
  const { fd, size } = openPlain(path, name)
  try {
    const hash = hasher(format, size)
    const part = Buffer.allocUnsafe(MB)
    for (let n = readSync(fd, part); n > 0; n = readSync(fd, part)) hash.update(part.subarray(0, n))
    return hash.digest("hex")
  } finally {
    closeSync(fd)
  }
}

function readPlain(path: string, name: string): Buffer {
  const { fd, size } = openPlain(path, name)
  try {
    const content = Buffer.alloc(size)
    let at = 0
    for (let n = 1; at < size && n > 0; at += n) n = readSync(fd, content, at, size - at, null)
    if (at !== size) throw new TreeError(`${show(name)} changed while it was being read.`)
    return content
  } finally {
    closeSync(fd)
  }
}

/** Writes one object into the private object folder. Thousands of files then cost no extra process. */
function writeBlob(git: Scratch, format: "sha1" | "sha256", content: Buffer): string {
  const id = hasher(format, content.length).update(content).digest("hex")
  mkdirSync(join(git.objects, id.slice(0, 2)), { recursive: true })
  writeFileSync(join(git.objects, id.slice(0, 2), id.slice(2)), deflateSync(Buffer.concat([Buffer.from(`blob ${content.length}\0`), content])))
  return id
}

/** Which of these the folder's own .gitignore files leave out. "./" keeps a name like ":(top)x" from being read as an instruction. */
export async function ignoredPaths(git: Scratch, root: string, paths: string[]): Promise<Set<string>> {
  const input = paths.map((path) => `./${path}\0`).join("")
  const answer = await git.code(["check-ignore", "--no-index", "--stdin", "-z"], { worktree: root, input, ok: [0, 1], env: { GIT_LITERAL_PATHSPECS: "0" } })
  return new Set(answer.out.toString("utf8").split("\0").map((path) => path.slice(2)))
}

/** Every file and link that is not ignored, folder by folder. Tracked files count even when an ignore rule matches them. */
async function walk(git: Scratch, root: string, base: Map<string, Entry>, unread: Set<string>): Promise<string[]> {
  const folders = new Set<string>()
  for (const path of base.keys()) for (let at = path.lastIndexOf("/"); at > 0; at = path.lastIndexOf("/", at - 1)) folders.add(path.slice(0, at))
  const files: string[] = []
  let level = [""]
  let entries = 0
  while (level.length) {
    const found: { path: string; folder: boolean }[] = []
    for (const folder of level) {
      for (const raw of readdirSync(join(root, folder), { encoding: "buffer" })) {
        const name = raw.toString("utf8")
        const path = folder ? `${folder}/${name}` : name
        if (++entries > MOST_ENTRIES) throw new TreeError("The returned folder holds too many files.")
        // A name that git knew before is not this change's doing. One that is no text cannot be opened by it, so it counts as it was.
        const text = Buffer.from(name).equals(raw), old = base.has(path) || folders.has(path)
        if (!text && old) { unread.add(path); continue }
        const problem = !text ? `${show(path)} is not a valid file name.` : old ? null : nameProblem(path)
        if (problem) throw new TreeError(problem)
        const stat = lstatSync(join(root, path))
        // Git reads this file itself in the next step, so it must be harmless to open.
        if (name === ".gitignore" && !stat.isFile()) throw new TreeError(`${show(path)} is not an ordinary file.`)
        found.push({ path, folder: stat.isDirectory() })
      }
    }
    const untracked = found.filter(({ path }) => !base.has(path) && !folders.has(path)).map(({ path }) => path)
    const ignored = untracked.length ? await ignoredPaths(git, root, untracked) : new Set<string>()
    level = []
    for (const { path, folder } of found) {
      if (ignored.has(path)) continue
      if (folder) level.push(path)
      else files.push(path)
    }
  }
  return files
}

/**
 * Compares a returned folder with a revision and loads the result into the
 * private index. Refuses new or changed links, special files, submodules,
 * git's own files, and names that some computers would mix up.
 */
export async function loadTree(git: Scratch, format: "sha1" | "sha256", revision: string, root: string): Promise<void> {
  const top = lstatSync(root, { throwIfNoEntry: false })
  if (!top?.isDirectory()) throw new TreeError("The returned folder does not exist or is a link.")
  const base = await listTree(git, revision)
  const unread = new Set<string>(), files = await walk(git, root, base, unread)
  const clash = collision(files, base.keys())
  if (clash) throw new TreeError(clash)

  const modules = [...base].filter(([, entry]) => entry.mode === "160000").map(([path]) => path)
  const present = new Set(files)
  const removed = [...base.keys()].filter((path) => !present.has(path) && !modules.includes(path) && ![...unread].some((name) => path === name || path.startsWith(`${name}/`)))
  const written: string[] = []
  let total = 0
  for (const path of files) {
    const at = join(root, path)
    const stat = lstatSync(at)
    const old = base.get(path)
    const module = modules.find((name) => path === name || path.startsWith(`${name}/`))
    if (module) throw new TreeError(`${show(path)} is inside the separate project ${show(module)}, which cannot be changed from here.`)
    if (stat.isSymbolicLink()) {
      const target = readlinkSync(at, { encoding: "buffer" })
      if (old?.mode === "120000" && old.id === hasher(format, target.length).update(target).digest("hex")) continue
      throw new TreeError(`${show(path)} is a link. Links cannot be added or changed.`)
    }
    if (stat.nlink > 1) throw new TreeError(`${show(path)} shares its content with another file. Shared files cannot be returned.`)
    if (stat.mode & 0o7000) throw new TreeError(`${show(path)} has special permissions. Only the executable mark can be changed.`)
    if (old?.mode === "120000") throw new TreeError(`${show(path)} was a link and is now a file. Links cannot be changed.`)
    const mode = stat.mode & 0o100 ? "100755" : "100644"
    if (old && old.size === stat.size && old.id === hashFile(at, path, format)) {
      if (old.mode !== mode) written.push(`${mode} ${old.id}\t${path}\0`)
      continue
    }
    const problem = nameProblem(path)
    if (problem) throw new TreeError(problem)
    total += stat.size
    if (stat.size > LARGEST_FILE) throw new TreeError(`${show(path)} is ${Math.ceil(stat.size / MB)} MB. Changed files may be at most ${LARGEST_FILE / MB} MB.`)
    if (total > LARGEST_CHANGE) throw new TreeError(`The change is larger than ${LARGEST_CHANGE / MB} MB in total.`)
    written.push(`${mode} ${writeBlob(git, format, readPlain(at, path))}\t${path}\0`)
  }
  const none = "0".repeat(format === "sha1" ? 40 : 64)
  await git.git(["read-tree", revision])
  // Removals first, so a file can make place for a folder of the same name.
  const input = [...removed.map((path) => `0 ${none}\t${path}\0`), ...written].join("")
  if (input) await git.git(["update-index", "-z", "--index-info"], { input })
}
