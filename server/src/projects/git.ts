// Git for the projects of the service: a copy of a repository or a bundle, an empty one, and the finished work as a bundle. Nothing of a repository
// runs: no hooks, no filters, no submodules, no program that its settings name.

import { chmodSync, existsSync, lstatSync, mkdirSync, realpathSync, renameSync, rmSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join } from "node:path"
import { environment } from "../../../engine/src/git/command"
import { git as plainGit } from "../../../engine/src/git/plain"

/** Something about a repository that a person can put right, in a sentence. */
export class RepositoryFault extends Error {}

/** Who makes the first commit in a project of ours. */
const US = { name: "Daychain", email: "factory@daychain.invalid" }
const QUIET = ["core.hooksPath=/dev/null", "core.fsmonitor=false", "protocol.ext.allow=never", "filter.lfs.smudge=", "filter.lfs.process=", "filter.lfs.required=false", "submodule.recurse=false", "init.templateDir=", "advice.detachedHead=false"].flatMap(setting => ["-c", setting])
const COPY_MS = 30 * 60_000

/** What an address of a repository may be. A sign-in in it would end up in the settings of the copy and in the log. */
export function addressFault(address: string): string | null {
  if (address.startsWith("-") || /[\s\u0000-\u001f]/.test(address)) return "That is no address of a repository."
  if (isAbsolute(address)) return existsSync(address) && statSync(address).isDirectory() ? null : `${address} is not a folder on the factory's computer.`
  if (/^[\w.-]+@[\w.-]+:[^\s]+$/.test(address)) return null
  const url = URL.canParse(address) ? new URL(address) : null
  if (!url || !["https:", "ssh:"].includes(url.protocol)) return "Give the address as https://…, ssh://… or git@host:owner/name."
  return url.password || (url.username && url.protocol === "https:") ? "Leave the name and the password out of the address. Git uses the sign-in that it has on the factory's computer." : null
}

/** Copies a repository or a bundle into a folder that does not exist yet. It appears there whole or not at all. */
export async function copyRepository(from: { address: string } | { bundle: string }, folder: string, signal?: AbortSignal): Promise<void> {
  const source = "bundle" in from ? from.bundle : from.address, here = isAbsolute(source), fresh = `${folder}.new`
  rmSync(fresh, { recursive: true, force: true })
  mkdirSync(dirname(folder), { recursive: true, mode: 0o700 })
  // The person's own settings stay in force for the way there: how they sign in to their forge. What a repository brings does not.
  const env: Record<string, string> = {
    PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: process.env["HOME"] ?? homedir(), LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/usr/bin/false", SSH_ASKPASS: "/usr/bin/false", GIT_LFS_SKIP_SMUDGE: "1",
    GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o ConnectTimeout=20", GIT_ALLOW_PROTOCOL: here ? "file" : "https:ssh", ...(process.env["SSH_AUTH_SOCK"] ? { SSH_AUTH_SOCK: process.env["SSH_AUTH_SOCK"] } : {}),
  }
  const child = Bun.spawn(["git", ...QUIET, "clone", "--quiet", "--no-recurse-submodules", "--no-hardlinks", "--template=", "--", source, fresh], { cwd: dirname(folder), env, stdin: "ignore", stdout: "ignore", stderr: "pipe", timeout: COPY_MS, killSignal: "SIGKILL", ...(signal ? { signal } : {}) })
  const [err, code] = await Promise.all([new Response(child.stderr).text(), child.exited])
  try {
    if (signal?.aborted) throw new RepositoryFault("It was stopped. Nothing of the copy was kept.")
    if (code !== 0) throw new RepositoryFault(why(err, source))
    const ask = plainGit(fresh), out = async (...args: string[]) => new TextDecoder().decode(await ask(args)).trim()
    // A bundle can come without a word about which branch is the main one. Then it is main, master, or the only one.
    if (!(await out("rev-parse", "--verify", "--quiet", "HEAD^{commit}").catch(() => ""))) {
      const branches = (await out("for-each-ref", "--format=%(refname:lstrip=3)", "refs/remotes/origin")).split("\n").filter(name => name && name !== "HEAD"), branch = ["main", "master"].find(name => branches.includes(name)) ?? branches[0]
      if (!branch) throw new RepositoryFault("The repository has no commit yet. Begin with an empty project, or commit something first.")
      await ask([...QUIET, "checkout", "--quiet", "-B", branch, `refs/remotes/origin/${branch}`])
    }
    // The bundle is thrown away after this, so it is no place to come back to.
    if ("bundle" in from) await ask(["remote", "remove", "origin"]).catch(() => {})
    if (existsSync(folder)) throw new RepositoryFault(`${folder} exists already.`)
    chmodSync(fresh, 0o700)
    renameSync(fresh, folder)
  } finally { rmSync(fresh, { recursive: true, force: true }) }
}
const why = (said: string, source: string): string => {
  const text = said.replaceAll(/([a-z]+:\/\/)[^/\s@]+@/gi, "$1").trim()
  if (/could not read Username|Authentication failed|Permission denied|terminal prompts disabled/i.test(text)) return `The forge asks who you are. Sign git in on the factory's computer, so that "git clone ${source}" works there, and try again.`
  if (/not found|does not exist|does not appear to be a git repository|repository .* not/i.test(text)) return `There is no repository at ${source}, or it may not be seen.`
  if (/Could not resolve host|unable to access|timed out|Connection refused/i.test(text)) return `${source} cannot be reached from the factory's computer.`
  return `Git could not copy it: ${text.split("\n").filter(line => !/^Cloning into/.test(line)).slice(0, 3).join(" ").slice(0, 400) || "it did not say why"}`
}

export const isRepository = (folder: string): boolean => existsSync(join(folder, ".git"))
export async function makeRepository(folder: string): Promise<void> {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  await plainGit(folder)(["init", "--quiet", "--template=", "--initial-branch=main"])
}
export const hasCommit = async (folder: string): Promise<boolean> => { try { await plainGit(folder)(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]); return true } catch { return false } }
/** Only in a repository that Daychain made. In one of a person, commits are theirs. */
export async function commitAll(folder: string, message: string): Promise<void> {
  const git = plainGit(folder, US)
  await git(["add", "--all"])
  if (new TextDecoder().decode(await git(["status", "--porcelain"])).trim()) await git(["commit", "--quiet", "--no-verify", "-F", "-"], message)
}

/** The folder a person names, with every link followed, or the reason why it cannot be one. */
export function folderFault(path: string, home: string, user = homedir()): { folder: string } | { fault: string } {
  if (!isAbsolute(path)) return { fault: "Give the whole path of the folder, beginning with /." }
  if (!lstatSync(path, { throwIfNoEntry: false }) || !statSync(path, { throwIfNoEntry: false })?.isDirectory()) return { fault: `${path} is not a folder on the factory's computer.` }
  const folder = realpathSync(path), state = existsSync(home) ? realpathSync(home) : home
  if (folder === "/" || folder === realpathSync(user)) return { fault: `${path} is not a project. Give the folder of the project itself.` }
  if (folder === state || state.startsWith(`${folder}/`) || (folder.startsWith(`${state}/`) && !folder.startsWith(`${join(state, "projects")}/`))) return { fault: `${path} belongs to Daychain itself, so no project can be there.` }
  return { folder }
}

/** Questions to git in a repository, with the number that it ends with. */
const asking = (folder: string, ms = 10 * 60_000) => async (...args: string[]): Promise<{ code: number; out: string; err: string }> => {
  const env = { ...environment("/var/empty"), GIT_NO_REPLACE_OBJECTS: "1" }, child = Bun.spawn(["git", ...QUIET, ...args], { cwd: folder, env, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: ms, killSignal: "SIGKILL" })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { code, out: out.trim(), err: err.trim() }
}
const COMMIT = /^[0-9a-f]{7,64}$/, NAMED = /^\w[\w./+-]{0,99}$/
/** Whether this version, a commit or a tag, has that commit in it. Null: git cannot say it, for example because it does not know one of them. */
export async function holds(folder: string, version: string, commit: string): Promise<boolean | null> {
  if (!COMMIT.test(commit) || !NAMED.test(version) || !isRepository(folder)) return null
  const { code } = await asking(folder, 30_000)("merge-base", "--is-ancestor", `${commit}^{commit}`, `${version}^{commit}`)
  return code === 0 ? true : code === 1 ? false : null
}
/** Whether a commit is on the main branch, here or as the forge had it at the last fetch. Nothing is fetched. Null: there is no such branch, or git does not know the commit. */
export async function onMainBranch(folder: string, commit: string): Promise<boolean | null> {
  if (!COMMIT.test(commit) || !isRepository(folder)) return null
  let known = false
  const ask = asking(folder, 30_000), theirs = (await ask("symbolic-ref", "--quiet", "refs/remotes/origin/HEAD")).out.replace("refs/remotes/origin/", "")
  for (const name of new Set([...(theirs ? [theirs] : []), "main", "master"])) for (const place of ["refs/remotes/origin/", "refs/heads/"]) {
    const { code } = await ask("merge-base", "--is-ancestor", `${commit}^{commit}`, `${place}${name}^{commit}`)
    if (code === 0) return true
    if (code === 1) known = true
  }
  return known ? false : null
}

export type Finished = { branch: string; commit: string; base: string | null }
/** The branch with the finished work as a bundle. `have`: commits that the other side has. */
export async function bundleOf(folder: string, branch: string, have: string[], file: string): Promise<Finished | "nothing" | "no-branch"> {
  const ask = asking(folder)
  const tip = await ask("rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`)
  if (tip.code !== 0) return "no-branch"
  // Only what is part of this work can be left out of it.
  const known: string[] = []
  for (const commit of have) if ((await ask("merge-base", "--is-ancestor", commit, tip.out)).code === 0) known.push((await ask("rev-parse", "--verify", `${commit}^{commit}`)).out)
  if (known.includes(tip.out)) return "nothing"
  const made = await ask("bundle", "create", "--quiet", file, `refs/heads/${branch}`, ...known.map(commit => `^${commit}`))
  if (made.code !== 0) throw new RepositoryFault(`Git could not pack the work: ${made.err.slice(0, 300)}`)
  let base: string | null = null
  for (const commit of known) if (base === null || (await ask("merge-base", "--is-ancestor", base, commit)).code === 0) base = commit
  return { branch, commit: tip.out, base }
}
