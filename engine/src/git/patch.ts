// Patches: reading them, applying them and moving them to a newer revision.
//
// The reader accepts only the form this engine writes itself: git's format, one
// section per file, no renames. Anything else is refused, not guessed at.

import type { Patch } from "../contract"
import { secretsIn } from "../secrets"
import { sha256 } from "../text"
import type { HostGit, Scratch } from "./command"
import { withScratch } from "./command"
import { nameProblem, show } from "./names"

class PatchError extends Error {}

type Range = { start: number; count: number }
export type PatchFile = {
  path: string
  added: number
  removed: number
  kind: "added" | "deleted" | "changed"
  binary: boolean
  /** Size of the largest side of a binary change. */
  bytes: number
  /** Line ranges of the old file that the hunks cover, context included. */
  old: Range[]
  /** This file's own part of the patch text. */
  text: string
}

const FILE_MODES = new Set(["100644", "100755"])
const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 }

/** Undoes git's quoting of unusual names. Returns the name and what follows it. */
function unquote(text: string): { name: string; rest: string } {
  const bytes: number[] = []
  let i = 1
  while (i < text.length && text[i] !== '"') {
    if (text[i] !== "\\") {
      const char = String.fromCodePoint(text.codePointAt(i)!)
      bytes.push(...Buffer.from(char))
      i += char.length
      continue
    }
    const octal = /^[0-3][0-7]{2}/.exec(text.slice(i + 1, i + 4))?.[0]
    const byte = octal ? parseInt(octal, 8) : ESCAPES[text[i + 1] ?? ""]
    if (byte === undefined) throw new PatchError("The change contains a file name that cannot be read.")
    bytes.push(byte)
    i += octal ? 4 : 2
  }
  if (text[i] !== '"') throw new PatchError("The change contains a file name that cannot be read.")
  return { name: Buffer.from(bytes).toString("utf8"), rest: text.slice(i + 1) }
}

/** The one path in "a/x b/x". Without renames both halves are equal, which also settles names with spaces. */
function headerPath(rest: string): string {
  if (rest.startsWith('"')) {
    const left = unquote(rest)
    const right = left.rest.startsWith(' "') ? unquote(left.rest.slice(1)) : null
    if (right && !right.rest && left.name.startsWith("a/") && right.name === `b/${left.name.slice(2)}`) return left.name.slice(2)
  } else {
    const half = (rest.length - 1) / 2
    const left = rest.slice(0, half)
    if (Number.isInteger(half) && left.startsWith("a/") && rest.slice(half) === ` b/${left.slice(2)}`) return left.slice(2)
  }
  throw new PatchError("The change renames a file or has a header that cannot be read.")
}

const sideName = (line: string) => {
  const text = line.slice(4)
  // Git ends a name that contains a space with a tab.
  return text.startsWith('"') ? unquote(text).name : text.replace(/\t$/, "")
}

/** Reads a patch file by file. Throws a PatchError that says in plain words why it is refused. */
export function readPatch(text: string): PatchFile[] {
  if (!text) return []
  if (!text.endsWith("\n")) throw new PatchError("The change is cut off.")
  const lines = text.slice(0, -1).split("\n")
  const files: PatchFile[] = []
  const seen = new Set<string>()
  let i = 0
  while (i < lines.length) {
    const from = i
    const head = lines[i++]!
    if (!head.startsWith("diff --git ")) throw new PatchError("The change is not in git's format.")
    const path = headerPath(head.slice(11))
    const problem = nameProblem(path)
    if (problem) throw new PatchError(problem)
    if (seen.has(path)) throw new PatchError(`${show(path)} appears twice in the change.`)
    seen.add(path)
    const file: PatchFile = { path, added: 0, removed: 0, kind: "changed", binary: false, bytes: 0, old: [], text: "" }
    const mode = (value: string, removing = false) => {
      if (!FILE_MODES.has(value) && !(removing && value === "120000")) throw new PatchError(`${show(path)} is a link or a special file. Only ordinary files can be changed.`)
    }

    for (; i < lines.length; i++) {
      const line = lines[i]!
      const [, key, value] = /^(old mode|new mode|new file mode|deleted file mode) (\d{6})$/.exec(line) ?? []
      if (key) {
        mode(value!, key === "deleted file mode")
        if (key === "new file mode") file.kind = "added"
        if (key === "deleted file mode") file.kind = "deleted"
        continue
      }
      const index = /^index [0-9a-f]+\.\.[0-9a-f]+(?: (\d{6}))?$/.exec(line)
      if (!index) break
      if (index[1]) mode(index[1])
    }

    if (lines[i] === "GIT binary patch") {
      file.binary = true
      i++
      while (i < lines.length && !lines[i]!.startsWith("diff --git ")) {
        if (!/^(|(literal|delta) \d+|[A-Za-z][0-9A-Za-z!#$%&()*+;<=>?@^_`{|}~-]+)$/.test(lines[i]!)) throw new PatchError(`The binary change of ${show(path)} cannot be read.`)
        file.bytes = Math.max(file.bytes, Number(/^(?:literal|delta) (\d+)$/.exec(lines[i]!)?.[1] ?? 0))
        i++
      }
    } else if (lines[i]?.startsWith("--- ")) {
      const old = sideName(lines[i]!)
      const now = lines[i + 1]?.startsWith("+++ ") ? sideName(lines[i + 1]!) : ""
      if (old !== (file.kind === "added" ? "/dev/null" : `a/${path}`) || now !== (file.kind === "deleted" ? "/dev/null" : `b/${path}`))
        throw new PatchError(`The change names two different files for ${show(path)}.`)
      i += 2
      while (lines[i]?.startsWith("@@ ")) i = readHunk(lines, i, file)
      if (!file.old.length) throw new PatchError(`The change of ${show(path)} is empty.`)
    }
    if (i < lines.length && !lines[i]!.startsWith("diff --git ")) throw new PatchError(`The change of ${show(path)} contains a line that cannot be read.`)
    file.text = lines.slice(from, i).join("\n") + "\n"
    files.push(file)
  }
  return files
}

/** Reads one hunk by its own line counts, so content that looks like a header stays content. Returns the next line. */
function readHunk(lines: string[], at: number, file: PatchFile): number {
  const head = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(lines[at]!)
  if (!head) throw new PatchError(`The change of ${show(file.path)} has a part that cannot be read.`)
  const count = Number(head[2] ?? 1)
  let before = count
  let after = Number(head[3] ?? 1)
  let i = at + 1
  for (; before > 0 || after > 0; i++) {
    const sign = lines[i]?.[0]
    if (sign === "+") (after--, file.added++)
    else if (sign === "-") (before--, file.removed++)
    else if (sign === " ") (before--, after--)
    else if (sign !== "\\") throw new PatchError(`The change of ${show(file.path)} is cut off.`)
    if (before < 0 || after < 0) throw new PatchError(`The change of ${show(file.path)} does not match its own line counts.`)
  }
  if (lines[i]?.startsWith("\\ ")) i++
  file.old.push({ start: Number(head[1]), count })
  return i
}

/** Builds the contract's Patch from text. The counts and the digest always come from the text itself. */
export function parsePatch(text: string): Patch {
  return {
    text,
    files: readPatch(text).map(({ path, added, removed }) => ({ path, added, removed })),
    digest: sha256(text),
  }
}

/** The part of a patch that touches the chosen files, for example to separate tests from code. */
export const pickFiles = (patch: Patch, keep: (path: string) => boolean): Patch =>
  parsePatch(readPatch(patch.text).filter((file) => keep(file.path)).map((file) => file.text).join(""))

/** The changed lines of one file, or only the new ones, without their signs. Null when they cannot be read. */
export function changedLines(patch: Patch, path: string, which: "both" | "+" = "both"): string[] | null {
  try {
    const file = readPatch(patch.text).find((item) => item.path === path)
    if (!file || file.binary || !file.old.length) return null
    // The four header lines end with "+++"; everything after the first "@@" is content.
    return file.text.slice(file.text.indexOf("\n@@ ")).split("\n").filter((line) => line[0] === "+" || (which === "both" && line[0] === "-")).map((line) => line.slice(1))
  } catch {
    return null
  }
}

/** Files that nobody can read in a review, but that a product cannot do without. */
const ASSETS = /\.(png|jpe?g|gif|webp|avif|ico|icns|woff2?|ttf|otf|eot|mp3|mp4|webm|ogg|wav|pdf)$/i
const LARGEST_ASSET = 1024 * 1024
/** No reviewer reads longer lines than this on average, so a change of few lines can still be far too large. */
const LINE_BYTES = 200

/** What keeps a change from being judged by reading it, or null. */
export function contentFault(patch: Patch, diffLines: number): { reason: "scope" | "too_large"; detail: string } | null {
  let bytes = 0
  for (const file of readPatch(patch.text)) {
    if (!file.binary) { bytes += Buffer.byteLength(file.text); continue }
    if (file.kind === "deleted") continue
    if (!ASSETS.test(file.path)) return { reason: "scope", detail: `${show(file.path)} is not plain UTF-8 text, so nobody can review it. Write it as text, without zero bytes. Only images, fonts, sound, film and PDF files may be binary.` }
    if (file.bytes > LARGEST_ASSET) return { reason: "too_large", detail: `${show(file.path)} has ${file.bytes} bytes. A binary file may have at most ${LARGEST_ASSET}.` }
  }
  return bytes > diffLines * LINE_BYTES ? { reason: "too_large", detail: `The change is ${bytes} bytes of text and the limit is ${diffLines * LINE_BYTES}.` } : null
}

/** What a change would put into the repository for ever although it must not be there. Names the place and the kind, never the text. */
export function secretFault(patch: Patch): string | null {
  const names = patch.files.filter((file) => secretsIn(file.path).length)
  if (names.length) return "The name of a file holds what looks like a key or a password."
  for (const file of readPatch(patch.text)) {
    if (file.binary) continue
    // The lines are read together, because a private key stretches over several.
    const [found] = secretsIn((changedLines(patch, file.path, "+") ?? []).join("\n"))
    if (found) return `${show(file.path)} gets what looks like a secret (${found.rule}). Read it from the environment while the program runs, and use a value in tests that is plainly made up.`
  }
  return null
}

/** The change for somebody who reads it. What cannot be shown is named, so that nobody takes the rest for the whole. */
export function readable(patch: Patch): string {
  if (!patch.text.includes("\nGIT binary patch\n")) return patch.text
  return readPatch(patch.text).map((file) => (file.binary ? `diff --git ${show(file.path)}\n(${file.kind}: a binary file of ${file.bytes} bytes. Its content cannot be shown here.)\n` : file.text)).join("")
}

// ── With a repository ────────────────────────────────────────────────────────

export type TreeChange = { path: string; from: string; to: string }

/** What really differs between two trees, from git and not from any patch text. */
async function treeChanges(git: Scratch, before: string, after: string): Promise<TreeChange[]> {
  const fields = (await git.git(["diff-tree", "-r", "-z", "--raw", "--no-renames", "--no-abbrev", before, after])).toString("utf8").split("\0")
  const out: TreeChange[] = []
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [from, to] = fields[i]!.slice(1).split(" ")
    out.push({ path: fields[i + 1]!, from: from!, to: to! })
  }
  return out
}

/** Writes the difference between two trees as text that gives the same bytes back when applied. */
export async function treePatch(git: Scratch, before: string, after: string): Promise<Patch> {
  const diff = (extra: string[], paths: string[]) =>
    git.git([...extra, "diff-tree", "-p", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", before, after, ...(paths.length ? ["--", ...paths] : [])])
  const exact = (bytes: Buffer) => {
    const text = bytes.toString("utf8")
    return Buffer.from(text).equals(bytes) ? text : null
  }
  const all = exact(await diff([], []))
  if (all !== null) return parsePatch(all)
  // Some file is text in an older encoding. Only those files are written as binary, so nothing is lost and the rest stays readable.
  const attributes = `${git.dir}/binary-attributes`
  await Bun.write(attributes, "* -diff\n")
  let text = ""
  for (const { path } of await treeChanges(git, before, after)) text += exact(await diff([], [path])) ?? (await diff(["-c", `core.attributesFile=${attributes}`], [path])).toString("utf8")
  return parsePatch(text)
}

export class ConflictError extends Error {
  constructor(readonly files: string[]) {
    super(files.length ? `The change does not fit this revision any more: ${files.map(show).join(", ")}.` : "The change does not fit this revision any more.")
  }
}

/**
 * Applies a patch on top of a tree and returns the new tree. The result is
 * compared with what the patch said it would do, so a patch that git reads
 * differently from this file never gets through.
 */
export async function applyPatch(git: Scratch, tree: string, patch: Patch): Promise<string> {
  const files = readPatch(patch.text)
  await git.git(["read-tree", tree])
  if (!files.length) return (await git.git(["write-tree"])).toString("utf8").trim()
  const applied = await git.code(["apply", "--cached", "--whitespace=nowarn", "-"], { input: patch.text, ok: [0, 1, 128] })
  if (applied.code) {
    const named = new Set([...applied.err.matchAll(/^error: (.*): (?:patch does not apply|does not exist in index|already exists in index)$/gm)].map((found) => found[1]))
    if (named.size) throw new ConflictError(files.map((file) => file.path).filter((path) => named.has(path)))
    throw new PatchError(`Git cannot read the change. ${applied.err.slice(0, 300)}`)
  }
  const next = (await git.git(["write-tree"])).toString("utf8").trim()
  const changed = await treeChanges(git, tree, next)
  const said = new Set(files.map((file) => file.path))
  if (changed.length !== said.size || changed.some((change) => !said.has(change.path))) throw new PatchError("The change would touch other files than it names.")
  for (const change of changed) {
    const plain = FILE_MODES.has(change.to) && (change.from === "000000" || FILE_MODES.has(change.from))
    const removed = change.to === "000000" && change.from !== "160000"
    if (!plain && !removed) throw new PatchError(`${show(change.path)} would become a link or a special file.`)
  }
  return next
}

export type Rebased = { ok: true; patch: Patch } | { ok: false; conflicts: { path: string; why: string }[] }

type Side = { mode: string; id: string }

/**
 * Moves a patch made on `from` to the revision `onto` with a three-way merge, path by path.
 * This merge knows nothing of renames, so the result never touches a file the original did not,
 * and an earlier scope check still holds. (`git merge-tree` follows renames before Git 2.50,
 * whatever its settings say.)
 */
export async function rebasePatch(host: HostGit, patch: Patch, from: string, onto: string): Promise<Rebased> {
  return withScratch(host, false, async (git) => {
    const theirs = await applyPatch(git, from, patch)
    await git.git(["read-tree", "--empty"])
    await git.git(["read-tree", "-i", "-m", "--aggressive", from, onto, theirs])
    const open = new Map<string, (Side | undefined)[]>()
    for (const line of (await git.git(["ls-files", "-u", "-z"])).toString("utf8").split("\0").filter(Boolean)) {
      const tab = line.indexOf("\t"), [mode, id, stage] = line.slice(0, tab).split(" ")
      const sides = open.get(line.slice(tab + 1)) ?? []
      sides[Number(stage)] = { mode: mode!, id: id! }
      open.set(line.slice(tab + 1), sides)
    }
    const conflicts: { path: string; why: string }[] = []
    let settled = ""
    for (const [path, [, base, ours, mine]] of open) {
      const merged = base && ours && mine ? await mergeFile(git, base, ours, mine) : null
      if (merged) settled += `0 ${"0".repeat(merged.id.length)}\t${path}\0${merged.mode} ${merged.id}\t${path}\0`
      else conflicts.push({ path, why: base ? (ours ? (mine ? "Both changes edit the same lines." : "The file was changed in the meantime, and this change removes it.") : "The file was removed in the meantime.") : ours && mine ? "Another change added the same file." : "A file and a folder have the same name now." })
    }
    if (conflicts.length) return { ok: false, conflicts }
    if (settled) await git.git(["update-index", "-z", "--index-info"], { input: settled })
    const next = (await git.git(["write-tree"])).toString("utf8").trim()
    const said = new Set(patch.files.map((file) => file.path))
    const strayed = (await treeChanges(git, onto, next)).filter((change) => !said.has(change.path))
    if (strayed.length) throw new PatchError(`The change would touch files it does not name: ${strayed.map((change) => show(change.path)).join(", ")}.`)
    return { ok: true, patch: await treePatch(git, onto, next) }
  })
}

/** Both sides' edits of one ordinary file together, or null when they touch the same lines or the file is not text. */
async function mergeFile(git: Scratch, base: Side, ours: Side, mine: Side): Promise<Side | null> {
  const sides = [ours, base, mine]
  if (sides.some((side) => !FILE_MODES.has(side.mode))) return null
  const names = await Promise.all(
    sides.map(async (side, i) => {
      const name = `${git.dir}/merge-${i}`
      await Bun.write(name, await git.git(["cat-file", "blob", side.id]))
      return name
    }),
  )
  // The answer is the number of conflicts, or 255 for a file that is not text.
  const merged = await git.code(["merge-file", "-p", "-q", ...names], { ok: Array.from({ length: 256 }, (_, i) => i) })
  if (merged.code) return null
  const id = (await git.git(["hash-object", "-w", "--stdin"], { input: merged.out })).toString("utf8").trim()
  return { mode: ours.mode === base.mode ? mine.mode : ours.mode, id }
}
