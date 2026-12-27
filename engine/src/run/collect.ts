// Brings work back from a computer. The computer lists its files before and
// after a session; only what differs is copied into the clean checkout it was
// made from. Everything it answers was written by a model or by code a model
// wrote, so it is data: names are checked here, content by Repository.diff.

import { chmodSync, lstatSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { Computer, Patch } from "../contract"
import { collision, nameProblem, show } from "../git/names"
import { LARGEST_CHANGE, LARGEST_FILE, TreeError } from "../git/tree"
import type { HostRepository } from "../git/repository"

/** Files by path with their content hash and whether they may be run. */
export type Listing = Map<string, { hash: string; run: boolean }>

const MOST_FILES = 2_000
const LIST_BYTES = 64 * 1024 * 1024
const LIST_FILE = ".daychain-files"
// The list goes through a file, because the output of a command is cut in the middle when it is long.
export const listScript = `cd "$1" || exit 1
out=$2; rm -f "$out"
{ find . \\( -name .git -o -name node_modules -o -path "./$out" \\) -prune -o -type f -exec sha256sum {} +
printf "\\0= run\\0"
find . \\( -name .git -o -name node_modules -o -path "./$out" \\) -prune -o -type f -perm -u+x -print0
printf "= other\\0"
find . \\( -name .git -o -name node_modules \\) -prune -o ! -type f ! -type d -print0; } > "$out"`

/** `sha256sum` marks a line in which it wrote a backslash or a line break of the name another way. */
const asNamed = (name: string): string => name.replace(/\\([\\nr])/g, (_, sign: string) => ({ n: "\n", r: "\r" })[sign] ?? sign)

export async function listFiles(computer: Computer): Promise<{ files: Listing; other: Set<string> }> {
  const { workdir } = computer.recipe
  const made = await computer.exec(["sh", "-c", listScript, "list", workdir, LIST_FILE], { timeoutMs: 120_000 })
  if (made.exitCode !== 0) throw new Error(`The files in the computer could not be listed. ${made.stderr.trim().slice(0, 300)}`)
  const path = `${workdir}/${LIST_FILE}`, text = new TextDecoder().decode(await computer.readFile(path, LIST_BYTES))
  await computer.exec(["rm", "-f", path], { timeoutMs: 20_000 })
  const files: Listing = new Map(), other = new Set<string>()
  const [sums = "", ...names] = text.split("\0"), at = names.indexOf("= other")
  for (const line of sums.split("\n")) {
    const [, escaped, hash = "", name = ""] = /^(\\?)([0-9a-f]{64}) [ *]\.\/(.+)$/s.exec(line) ?? []
    // Where nobody marks a line break, the rest of such a name stands on a line of its own and counts as something that is there.
    if (hash) files.set(escaped ? asNamed(name) : name, { hash, run: false })
    else if (line) other.add(line)
  }
  // `find` begins every name with "./", so a file that is called like one of the marks between the lists is still told apart from it.
  for (const [n, name] of names.entries()) {
    if (!name.startsWith("./")) continue
    const path = name.slice(2)
    if (n > at) other.add(path)
    else if (files.has(path)) files.get(path)!.run = true
  }
  return { files, other }
}

/**
 * What the session changed, compared with `revision`. `folder` is the checkout
 * the computer was made from and is brought up to date on the way. `touched`
 * names every changed path, also those that already differ from the revision.
 */
export async function collect(o: { repository: HostRepository; revision: string; computer: Computer; folder: string; before: Awaited<ReturnType<typeof listFiles>> }): Promise<{ patch: Patch; touched: Set<string> }> {
  const { repository, computer, folder, before } = o
  const after = await listFiles(computer)
  const link = [...after.other].find(path => !before.other.has(path))
  if (link) throw new TreeError(`${show(link)} is a link or another special file. Only ordinary files can be handed in.`)
  // What the project had before is not this work's doing. Only a file that it adds or changes needs a name that everybody can read.
  const clash = collision(after.files.keys(), before.files.keys())
  if (clash) throw new TreeError(clash)
  const changed = [...after.files].filter(([path, file]) => { const old = before.files.get(path); return !old || old.hash !== file.hash || old.run !== file.run }).map(([path]) => path)
  const gone = [...before.files.keys()].filter(path => !after.files.has(path))
  const odd = changed.map(nameProblem).find(problem => problem !== null)
  if (odd) throw new TreeError(odd)
  // Build output would be left out by the comparison anyway, so it is not copied either.
  const ignored = await repository.ignored(folder, changed.filter(path => !before.files.has(path)))
  const wanted = changed.filter(path => !ignored.has(path))
  if (wanted.length > MOST_FILES) throw new TreeError(`${wanted.length} files changed. At most ${MOST_FILES} can be handed in at once.`)

  let total = 0
  for (const path of wanted) {
    const content = await computer.readFile(`${computer.recipe.workdir}/${path}`, LARGEST_FILE)
    if ((total += content.length) > LARGEST_CHANGE) throw new TreeError("The changed files are larger than 100 MB together.")
    const to = place(folder, path)
    // Removed first, so that writing never goes through a link of the project.
    rmSync(to, { force: true, recursive: true })
    writeFileSync(to, content, { flag: "wx" })
    chmodSync(to, after.files.get(path)!.run ? 0o755 : 0o644)
  }
  for (const path of gone) rmSync(place(folder, path), { force: true })
  return { patch: await repository.diff(o.revision, folder), touched: new Set([...wanted, ...gone]) }
}

/** The host path for a checked name. Every folder on the way must be a real folder, not a link to somewhere else. */
function place(folder: string, path: string): string {
  let at = folder
  for (const name of dirname(path) === "." ? [] : dirname(path).split("/")) {
    at = join(at, name)
    const seen = lstatSync(at, { throwIfNoEntry: false })
    if (seen && !seen.isDirectory()) {
      if (seen.isSymbolicLink()) throw new TreeError(`${show(path)} lies behind a link.`)
      rmSync(at)
    }
    mkdirSync(at, { recursive: true })
  }
  return join(folder, path)
}
