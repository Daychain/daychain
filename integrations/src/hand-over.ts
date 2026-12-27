// The changes of a session as one patch, made without touching the folder: the files, the index and the branch stay as they are. New files are
// written into a store of their own that is thrown away afterwards.

import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, delimiter, join, resolve } from "node:path"
import { code, type Env } from "./files"
import { Trouble } from "./trouble"

/** Never taken along, wherever they lie. Names in small letters. */
const SECRET = [/^\.env(\..*)?$/, /\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk|mobileprovision)$/, /^id_(rsa|dsa|ecdsa|ed25519)/, /^\.(netrc|npmrc|pypirc|pgpass|git-credentials|htpasswd)$/, /^(credentials|secrets?)(\.(json|ya?ml|toml|ini|txt))?$/, /^service-?account.*\.json$/]
export const looksSecret = (path: string): boolean => path.split("/").some(part => [".aws", ".ssh", ".gnupg"].includes(part.toLowerCase())) || SECRET.some(form => form.test(basename(path).toLowerCase()))

export type Patch = { patch: string; base: string; branch: string | null; files: { path: string; added: number | null; removed: number | null }[]; left: string[] }
const SETTINGS = ["core.hooksPath=/dev/null", "core.fsmonitor=false", "core.quotePath=false", "maintenance.auto=false", "gc.auto=0"].flatMap(setting => ["-c", setting])

export function git(env: Env, folder: string, args: string[], more: Env = {}): { ok: boolean; out: string; err: string } {
  let run
  try { run = Bun.spawnSync(["git", ...SETTINGS, ...args], { cwd: folder, env: { ...env, ...more, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" } as Record<string, string>, stdin: "ignore", timeout: 120_000, maxBuffer: 200_000_000 }) } catch (error) {
    if (code(error) === "ENOENT") throw new Trouble("Git was not found.", "Install git, then try again.")
    throw error
  }
  return { ok: run.exitCode === 0, out: run.stdout.toString(), err: run.stderr.toString().trim().slice(-400) }
}
const must = (result: { ok: boolean; out: string; err: string }, what: string): string => { if (result.ok) return result.out; throw new Trouble(what, result.err || "Git gave no reason.") }

/** Where the work of this folder began: what it has in common with the project's branch. */
function baseOf(env: Env, root: string, branch: string | null): string {
  const names = [...(branch ? [`origin/${branch}`, branch] : []), "origin/HEAD", "origin/main", "origin/master", "main", "master"]
  for (const name of names) { const found = git(env, root, ["merge-base", "HEAD", name, "--"]); if (found.ok) return found.out.trim() }
  // None of them has anything in common with it: then only what is not committed.
  return must(git(env, root, ["rev-parse", "--verify", "HEAD^{commit}"]), "This repository has no commit yet, so there is nothing to compare with.").trim()
}

export function makePatch(env: Env, folder: string, o: { branch: string | null; base?: string }): Patch {
  const top = git(env, folder, ["rev-parse", "--show-toplevel"])
  if (!top.ok) throw new Trouble("This folder is in no git repository.", "Go to the project that you want to hand over.")
  const root = top.out.trim(), base = o.base ?? baseOf(env, root, o.branch), aside = mkdtempSync(join(tmpdir(), "daychain-patch-"))
  try {
    const store = resolve(root, must(git(env, root, ["rev-parse", "--git-path", "objects"]), "The repository could not be read.").trim()), objects = join(aside, "objects")
    mkdirSync(objects)
    const own: Env = { GIT_INDEX_FILE: join(aside, "index"), GIT_OBJECT_DIRECTORY: objects, GIT_ALTERNATE_OBJECT_DIRECTORIES: [store, env["GIT_ALTERNATE_OBJECT_DIRECTORIES"]].filter(Boolean).join(delimiter) }
    // The copy knows which files are as they were, and which ones a sparse checkout leaves out on purpose.
    const index = resolve(root, must(git(env, root, ["rev-parse", "--git-path", "index"]), "The repository could not be read.").trim())
    if (existsSync(index)) copyFileSync(index, own["GIT_INDEX_FILE"]!)
    else must(git(env, root, ["read-tree", "HEAD"], own), "The repository could not be read.")
    must(git(env, root, ["add", "--all", "--", "."], own), "The changes could not be read.")
    const listed = must(git(env, root, ["diff", "--cached", "--numstat", "-z", "--no-renames", "--no-ext-diff", "--no-textconv", base, "--"], own), "The changes could not be compared.")
    const all = listed.split("\0").filter(Boolean).map(line => { const [added = "", removed = "", ...path] = line.split("\t"); return { path: path.join("\t"), added: added === "-" ? null : Number(added), removed: removed === "-" ? null : Number(removed) } })
    const left = all.filter(file => looksSecret(file.path)).map(file => file.path), files = all.filter(file => !looksSecret(file.path))
    const patch = files.length ? must(git(env, root, ["diff", "--cached", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", base, "--", ":(top)", ...left.map(path => `:(top,exclude,literal)${path}`)], own), "The patch could not be made.") : ""
    const branch = git(env, root, ["symbolic-ref", "--short", "-q", "HEAD"])
    return { patch, base, branch: branch.ok ? branch.out.trim() : null, files, left }
  } finally { rmSync(aside, { recursive: true, force: true }) }
}

export const inRepository = (env: Env, folder: string): boolean => git(env, folder, ["rev-parse", "--git-dir"]).ok
/** Makes a folder of its own out of a bundle. The answer: how the product says that it is started, as a command or by its README. Nothing of it runs here. */
export function copyBundle(env: Env, folder: string, bundle: string, o: { branch: string; commit: string }, into: string): { command: string } | "readme" | null {
  if (!/^[0-9a-f]{40,64}$/.test(o.commit) || !git(env, folder, ["check-ref-format", "--branch", o.branch]).ok) throw new Trouble("The factory named a branch or commit that git does not know as one.", "Nothing was taken over.")
  must(git(env, folder, ["clone", "-q", "--no-tags", "--branch", o.branch, "--", bundle, into]), "The copy could not be made.")
  if (git(env, into, ["rev-parse", "HEAD"]).out.trim() !== o.commit) { rmSync(into, { recursive: true, force: true }); throw new Trouble("What arrived is not the work that the factory named.", "Nothing was kept. Try again.") }
  // What comes later arrives under the name of the factory's branch, so the copy itself is on one of its own. The bundle is gone after this.
  if (o.branch !== "main") must(git(env, into, ["branch", "-m", o.branch, "main"]), "The copy could not be made.")
  git(env, into, ["remote", "remove", "origin"])
  try {
    const { scripts, dependencies, devDependencies } = JSON.parse(readFileSync(join(into, "package.json"), "utf8")) as Record<string, Record<string, unknown> | undefined>
    if (typeof scripts?.["start"] === "string") return { command: `${Object.keys({ ...dependencies, ...devDependencies }).length ? "npm install && " : ""}npm start` }
  } catch { /* It is no program of that kind. */ }
  return existsSync(join(into, "README.md")) ? "readme" : null
}
/** Takes a bundle into the repository as a branch of its own. A branch that is there and has other work is never moved. */
export function takeBundle(env: Env, folder: string, bundle: string, o: { branch: string; commit: string }): string {
  if (!/^[0-9a-f]{40,64}$/.test(o.commit) || !git(env, folder, ["check-ref-format", "--branch", o.branch]).ok) throw new Trouble("The factory named a branch or commit that git does not know as one.", "Nothing was taken over.")
  if (!existsSync(bundle)) throw new Trouble("The work did not arrive.", "Try again.")
  must(git(env, folder, ["rev-parse", "--git-dir"]), "This folder is in no git repository.")
  const before = git(env, folder, ["rev-parse", "--verify", "-q", `refs/heads/${o.branch}`]).out.trim()
  if (before === o.commit) return o.branch
  must(git(env, folder, ["bundle", "verify", "-q", bundle]), "The work cannot be put on what this repository has.")
  must(git(env, folder, ["fetch", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", bundle, `${o.commit}:refs/heads/${o.branch}`]), before ? `The branch ${o.branch} is here already and has other work in it. It was not changed.` : "The work could not be taken over.")
  return o.branch
}
/** Whether what is checked out here was made on that commit. */
export const buildsOn = (env: Env, folder: string, commit: string): boolean => hasCommit(env, folder, commit) && git(env, folder, ["merge-base", "--is-ancestor", commit, "HEAD"]).ok
const hasCommit = (env: Env, folder: string, commit: string): boolean => /^[0-9a-f]{7,64}$/.test(commit) && git(env, folder, ["cat-file", "-e", `${commit}^{commit}`]).ok
/** The branch, when this repository has its commit already. Then it is only given its name. Null: it has to be fetched. */
export function branchHere(env: Env, folder: string, o: { branch: string; commit: string }): string | null {
  if (!git(env, folder, ["check-ref-format", "--branch", o.branch]).ok || !hasCommit(env, folder, o.commit)) return null
  const before = git(env, folder, ["rev-parse", "--verify", "-q", `refs/heads/${o.branch}`]).out.trim()
  if (before && before !== o.commit) throw new Trouble(`The branch ${o.branch} is here already and has other work in it.`, "It was not changed. Go on in it, or give it another name first.")
  if (!before) must(git(env, folder, ["branch", o.branch, o.commit]), "The branch could not be made.")
  return o.branch
}
/** What this repository has already, so that the factory sends only the rest. */
export const commitsHere = (env: Env, folder: string): string[] => [...new Set(git(env, folder, ["for-each-ref", "--sort=-committerdate", "--format=%(objectname)", "refs/heads", "refs/remotes"]).out.split("\n").filter(line => /^[0-9a-f]{40,64}$/.test(line)))].slice(0, 50)
