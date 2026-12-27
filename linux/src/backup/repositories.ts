// A git repository in a backup: everything its branches and tags hold as one bundle, and what a person or an agent changed
// in its folder and did not commit. In the backup it lies in the folder MARK, and everything else keeps its own place.

import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { remove } from "../update/files"
import { needed } from "./config"
import { staysInside } from "./parcel"

export const MARK = ".git.daychain"
type Kept = { bare: boolean; format: string; head: string; gone: string[]; /** As `standing` gives it. The bundle may hold more, because work goes on while it is written. */ stood: string; /** Where its history was cut off when somebody fetched it: the commits whose parents are not there. */ shallow?: string }

/** Its hooks and its file watcher do not run here, and nothing is fetched. */
function git(folder: string, args: string[], fine: number[] = [0]): string {
  const quiet = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "gc.auto=0", "-c", "maintenance.auto=false"]
  const made = Bun.spawnSync(["git", ...quiet, ...args], { cwd: folder, env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: "/nonexistent", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", LC_ALL: "C" } })
  if (made.exitCode === null || !fine.includes(made.exitCode)) throw new Error(`git ${args[0]} failed in ${folder}: ${made.stderr.toString().trim().slice(0, 300)}`)
  return made.stdout.toString()
}

/** Where every branch and tag stands. The same text twice means that nothing moved in between. */
export const standing = (folder: string): string => git(folder, ["for-each-ref", "--format=%(objectname) %(refname)"])

/** Which of these commits no branch or tag of the repository holds. */
export function missing(folder: string, commits: string[]): string[] {
  if (!standing(folder)) return commits
  const held = new Set(git(folder, ["rev-list", "--all"]).split("\n"))
  return commits.filter(commit => !held.has(commit))
}

/**
 * Writes the repository to `into`, a new folder, with its branches where they `stood`. Gives the changed files that have to come
 * along, relative to the repository, or null when a branch was thrown away meanwhile and its commits with it. `theirs`: it is the
 * folder of a person, and only what is `only` comes along of what stands in no commit.
 */
export function bundle(folder: string, into: string, stood: string, theirs?: { only(path: string): boolean }): { files: string[]; links: string[] } | null {
  mkdirSync(into, { recursive: true, mode: 0o700 })
  const [own = "", common = ""] = git(folder, ["rev-parse", "--absolute-git-dir", "--git-common-dir"]).trim().split("\n"), bare = git(folder, ["rev-parse", "--is-bare-repository"]).trim() === "true"
  if (stood) git(folder, ["bundle", "create", "-q", join(into, "bundle"), "--all"])
  const now = new Set(standing(folder).split("\n"))
  for (const line of stood.split("\n")) if (line && !now.has(line) && !grew(folder, line)) return null
  writeFileSync(join(into, "config"), configOf(folder, join(resolve(folder, common), "config")))
  const cut = join(resolve(folder, common), "shallow")
  const changed = bare ? [] : git(folder, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"]).split("\0").filter(Boolean).map(line => line.slice(3)).filter(path => theirs?.only(path) ?? true)
  const kind = (path: string) => lstatSync(join(folder, path), { throwIfNoEntry: false })
  const kept: Kept = { bare, format: git(folder, ["rev-parse", "--show-object-format"]).trim(), head: readFileSync(join(own, "HEAD"), "utf8").trim(), gone: changed.filter(path => !kind(path)), stood, ...(existsSync(cut) ? { shallow: readFileSync(cut, "utf8") } : {}) }
  writeFileSync(join(into, "kept.json"), JSON.stringify(kept))
  return { files: changed.filter(path => kind(path)?.isFile()), links: changed.filter(path => kind(path)?.isSymbolicLink()) }
}

function grew(folder: string, line: string): boolean {
  const [was = "", name = ""] = line.split(" ")
  return git(folder, ["for-each-ref", "--format=yes", `--contains=${was}`, name], [0, 129]).trim() === "yes"
}

const configOf = (folder: string, file: string): string => needed(git(folder, ["config", "--file", file, "--list", "-z"]))

/** What a copy says of a repository. Whoever can write on the disk that it lies on can have written it, so nothing in it may reach further than its folder. */
function keptIn(file: string): Kept {
  const kept = JSON.parse(readFileSync(file, "utf8")) as Kept, lines = (text: unknown, form: RegExp): boolean => typeof text === "string" && text.split("\n").every(line => line === "" || form.test(line))
  if (typeof kept.bare !== "boolean" || !/^sha(1|256)$/.test(kept.format) || !/^(ref: refs\/heads\/\S+|[0-9a-f]{40,64})$/.test(kept.head) || !lines(kept.stood, /^[0-9a-f]{40,64} refs\/\S+$/) || (kept.shallow !== undefined && !lines(kept.shallow, /^[0-9a-f]{40,64}$/)) || !Array.isArray(kept.gone) || !kept.gone.every(path => typeof path === "string" && staysInside(path))) throw new Error("What this copy says of one of its projects cannot be used, so nothing of it was used.")
  return kept
}
/** A link that the project itself brings may lead out of it. What lies behind one is never touched. */
const isOwn = (folder: string, path: string): boolean => path.split("/").slice(0, -1).every((_, at, parts) => lstatSync(join(folder, ...parts.slice(0, at + 1)), { throwIfNoEntry: false })?.isDirectory() ?? false)

/** Makes the repository again in `folder`, where its changed files lie already. */
export function unbundle(folder: string): void {
  const from = join(folder, MARK), kept = keptIn(join(from, "kept.json")), own = kept.bare ? folder : join(folder, ".git")
  git(folder, ["init", "-q", `--object-format=${kept.format}`, "-b", "daychain-none", ...(kept.bare ? ["--bare"] : []), "."])
  // Without it git would look for the parents that were never there, and take nothing.
  if (kept.shallow) writeFileSync(join(own, "shallow"), kept.shallow)
  if (existsSync(join(from, "bundle"))) git(folder, ["fetch", "-q", "--no-write-fetch-head", join(from, "bundle"), "+refs/*:refs/*"])
  const lines = kept.stood.split("\n").filter(Boolean), names = new Set(lines.map(line => line.slice(line.indexOf(" ") + 1)))
  for (const line of lines) git(folder, ["update-ref", line.slice(line.indexOf(" ") + 1), line.slice(0, line.indexOf(" "))])
  for (const name of git(folder, ["for-each-ref", "--format=%(refname)"]).split("\n")) if (name && !names.has(name)) git(folder, ["update-ref", "-d", name])
  // Taken apart once more: a copy from before this rule, or one that somebody changed, can name programs that git would start at the next line.
  appendFileSync(join(own, "config"), configOf(folder, join(from, "config")))
  writeFileSync(join(own, "HEAD"), `${kept.head}\n`)
  if (!kept.bare && git(folder, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], [0, 1, 128])) {
    git(folder, ["read-tree", "HEAD"])
    // Leaves a file alone that is there already, and says so with 1.
    git(folder, ["checkout-index", "--all", "--quiet"], [0, 1])
    for (const path of kept.gone) if (isOwn(folder, path)) remove(join(folder, path))
  }
  remove(from)
}
