// Gets one exact commit of somebody's repository as data. Nothing is checked out
// and nothing in it can run: no hook, no filter, no submodule, no setting of its
// own. What cannot be read as a file is left out and named, so that one link
// somewhere does not hide a hundred good parts.

import { lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CommandError, environment, run } from "../../engine/src/git/command"
import { nameProblem } from "../../engine/src/git/names"
import { type Files, passedOver, readPlain } from "../../factory/src/files"
import { LICENCE_FILE } from "./licence"

export type Fetched = {
  files: Files
  /** Null for a folder on this machine. */
  commit: string | null
  /**
   * Whether a branch or a tag of this repository leads to the commit. A forge keeps a repository and every copy of it in one
   * store, so a commit that a stranger put into a copy answers under the address of the original too. Null when that could not be
   * found out, for example because the history is too long. For a folder on this machine it says nothing, and is true.
   */
  belongs: boolean | null
  skipped: { path: string; why: string }[]
  /** When only one folder was asked for: the licences in the folders above it, the nearest first. */
  above: Files
}

/** Something a person can put right. */
export class SourceFault extends Error {
  constructor(what: string, readonly fix: string) { super(what) }
}

export type Git = { url: string; ref: string | null; path: string; /** Exactly this one, whatever the name points at now. */ commit?: string | null; /** It was looked at before, so whether it belongs there is not asked again. */ known?: true; /** Only for tests: a repository on this machine. */ local?: true }

const COMMIT = /^[0-9a-f]{40}([0-9a-f]{24})?$/
const SETTINGS = ["core.hooksPath=/dev/null", "core.fsmonitor=false", "credential.helper=", "http.followRedirects=false", "fetch.recurseSubmodules=false", "submodule.recurse=false", "maintenance.auto=false", "gc.auto=0", "protocol.version=2", "core.logAllRefUpdates=false"]
const LONGEST = 3 * 60_000
/** For reading a history without its files. */
const HISTORY = 60_000
/** In blocks of 512 bytes, for the one file that git writes: 256 MB. */
const PACK_BLOCKS = 524_288
const LARGEST = 1024 * 1024
const MOST_FILES = 20_000
const MOST_BYTES = 128 * 1024 * 1024
/** Agents read text. These are none that would help them, so they are not even loaded. */
const NO_TEXT = /\.(png|jpe?g|gif|webp|svg|sig|avif|ico|icns|bmp|tiff?|mp[34]|mov|webm|wav|ogg|woff2?|ttf|otf|eot|pdf|zip|gz|tgz|bz2|xz|7z|jar|wasm|so|dylib|dll|exe|node|bin|docx|xlsx|pptx|skill|mcpb|dxt|sqlite|db)$/i

type Run = (args: string[], more?: { input?: string; timeoutMs?: number }) => Promise<Buffer>
/** A git of its own in an empty folder that is gone afterwards. */
async function withGit<T>(what: { ref: string | null; local?: true | undefined }, work: (git: Run, dir: string) => Promise<T>): Promise<T> {
  if (!Bun.which("git")) throw new SourceFault("Git is not installed on this machine", "Install it, then try again.")
  const dir = mkdtempSync(join(tmpdir(), "daychain-look-")), env = { ...environment(dir), GIT_ALLOW_PROTOCOL: what.local ? "file" : "https", GIT_NO_REPLACE_OBJECTS: "1", GIT_CEILING_DIRECTORIES: tmpdir() }
  const git: Run = async (args, more = {}) => (await run(["sh", "-c", `ulimit -f ${PACK_BLOCKS} && exec "$@"`, "sh", "git", "--no-pager", ...SETTINGS.flatMap(item => ["-c", item]), ...args], dir, env, { timeoutMs: LONGEST, ...more })).out
  try { return await work(git, dir) } catch (error) {
    if (!(error instanceof CommandError)) throw error
    const { detail } = error
    if (/could not read Username|Authentication failed|terminal prompts disabled|\b40[13]\b|not found|does not appear to be a git/i.test(detail)) throw new SourceFault("this repository is private or does not exist", "Daychain uses no sign-in to look at things. For a private one, clone it yourself and give the whole path of the folder.")
    if (/not our ref|unadvertised|no such remote ref/i.test(detail)) throw new SourceFault(`this repository does not have ${what.ref}`, "Name a branch, a tag or a commit that is there.")
    if (/file too large|File size limit/i.test(`${detail} ${error.what}`)) throw new SourceFault("this repository has more than 256 MB", "Clone it yourself and give the path of the one folder you want.")
    throw new SourceFault(`this repository could not be read: ${detail.split("\n").find(line => /^(fatal|error):/.test(line)) ?? (detail.split("\n")[0] || error.what)}`, "Try again in a moment.")
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

export async function fetchCommit({ url, ref, path, commit: wanted = null, known, local }: Git): Promise<Fetched> {
  const named = wanted ?? (ref !== null && COMMIT.test(ref) ? ref : null), got = await withGit({ ref: wanted ?? ref, local }, async (git, dir) => {
    const commit = named ?? (await tip(git, url, ref))
    await init(git, dir, commit)
    await git([...FETCH, "--depth=1", `--filter=blob:limit=${LARGEST}`, url, commit])
    return { ...(await contents(git, commit, path)), commit }
  })
  // What a branch or a tag points at is there by itself. Only a commit that somebody names can be from elsewhere.
  return { ...got, belongs: !named || known ? true : await leads({ url, local, commit: named }) }
}
const FETCH = ["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head"]
const init = (git: Run, dir: string, commit: string): Promise<Buffer> => git(["init", "--quiet", "--bare", "--template=", ...(commit.length === 64 ? ["--object-format=sha256"] : []), dir])

/** Whether a branch or a tag leads to this commit. Changes that somebody only proposes have names too (refs/pull, refs/merge-requests); those do not count. */
const leads = ({ url, local, commit }: { url: string; local?: true | undefined; commit: string }): Promise<boolean | null> => history({ url, local, commit }, async (git, read) => {
  if ((await git(["ls-remote", "--quiet", "--heads", "--tags", url])).toString("utf8").split("\n").some(line => line.startsWith(commit))) return true
  await read(["refs/heads/*:refs/heads/*", "refs/tags/*:refs/tags/*"])
  return (await holds(git, commit)) && (await git(["for-each-ref", "--count=1", `--contains=${commit}`])).length > 0
})
/** Whether the newer state of a source builds on the older one. If not, somebody has replaced its history. */
export const followsCommit = ({ url, local, older, newer }: { url: string; local?: true; older: string; newer: string }): Promise<boolean | null> => history({ url, local, commit: newer }, async (git, read) => {
  await read([newer])
  return (await holds(git, older)) && (await git(["rev-list", "--count", "--max-count=1", older, `^${newer}`])).toString("utf8").trim() === "0"
})
/** Only the commits, without a single file. Null when it takes too long, is too large, or nobody answers. */
async function history(what: { url: string; local: true | undefined; commit: string }, work: (git: Run, read: (refs: string[]) => Promise<unknown>) => Promise<boolean>): Promise<boolean | null> {
  try {
    return await withGit({ ref: what.commit, local: what.local }, async (git, dir) => {
      await init(git, dir, what.commit)
      return work(git, refs => git([...FETCH, "--filter=tree:0", what.url, ...refs], { timeoutMs: HISTORY }))
    })
  } catch (error) { if (error instanceof SourceFault) return null; throw error }
}
const holds = async (git: Run, commit: string): Promise<boolean> => (await git(["cat-file", "--batch-check"], { input: `${commit}\n` })).toString("utf8").includes(" commit ")

export const newestCommit = ({ url, ref, local }: Pick<Git, "url" | "ref" | "local">): Promise<string> => (ref !== null && COMMIT.test(ref) ? Promise.resolve(ref) : withGit({ ref, local }, git => tip(git, url, ref)))

/** What a branch or a tag points at now. A branch wins over a tag of the same name. */
async function tip(git: Run, url: string, ref: string | null): Promise<string> {
  const wanted = ref === null ? ["HEAD"] : [`refs/heads/${ref}`, `refs/tags/${ref}^{}`, `refs/tags/${ref}`]
  const found = new Map((await git(["ls-remote", "--quiet", url, ...wanted])).toString("utf8").split("\n").map(line => line.split("\t") as [string, string]).map(([id, name]) => [name, id]))
  const hit = wanted.map(name => found.get(name)).find(id => id && COMMIT.test(id))
  if (!hit) throw new SourceFault(ref === null ? "this repository is empty" : `this repository has no branch or tag "${ref}"`, "Name one that is there, or a whole commit of 40 characters.")
  return hit
}

async function contents(git: Run, commit: string, path: string): Promise<Omit<Fetched, "commit" | "belongs">> {
  const lines = async (args: string[]): Promise<{ mode: string; type: string; id: string; size: string; full: string }[]> => (await git(["ls-tree", "-z", "--long", "--full-tree", ...args])).toString("utf8").split("\0").filter(Boolean).map(line => { const [, mode, type, id, size, full] = /^(\d+) (\w+) ([0-9a-f]+) +(\d+|-|BAD)\t([\s\S]+)$/.exec(line)!; return { mode: mode!, type: type!, id: id!, size: size!, full: full! } })
  const wanted: { name: string; id: string; above?: true }[] = [], keep = sorter()
  for (const { mode, type, id, size, full } of await lines(["-r", commit, ...(path ? ["--", `${path}/`] : [])])) {
    const name = path ? full.slice(path.length + 1) : full
    if (keep.takes(name, mode === "120000" ? "link" : type !== "blob" ? "submodule" : size === "BAD" ? Infinity : Number(size))) wanted.push({ name, id })
  }
  if (!wanted.length && !keep.skipped.length) throw new SourceFault(path ? `this repository has no folder "${path}"` : "this repository is empty", "Correct the folder.")
  for (let folder = path; folder;) {
    folder = folder.slice(0, Math.max(0, folder.lastIndexOf("/")))
    for (const { mode, id, size, full } of await lines([commit, ...(folder ? ["--", `${folder}/`] : [])])) if (LICENCE_FILE.test(full.slice(full.lastIndexOf("/") + 1)) && /^100/.test(mode) && Number(size) <= LARGEST) wanted.push({ name: full, id, above: true })
  }
  const files: Files = new Map(), above: Files = new Map(), all = wanted.length ? await git(["cat-file", "--batch"], { input: wanted.map(item => `${item.id}\n`).join("") }) : Buffer.alloc(0)
  let at = 0
  for (const item of wanted) {
    const end = all.indexOf(10, at), size = Number(all.subarray(at, end).toString().split(" ")[2])
    const into = item.above ? above : files
    into.set(item.name, new Uint8Array(all.subarray(end + 1, end + 1 + size)))
    at = end + 1 + size + 1
  }
  return { files, skipped: keep.skipped, above }
}

/** A folder on this machine, by the same rules. */
export function readLocal(root: string): Fetched {
  if (!lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new SourceFault(`${root} is not a folder on this machine`, "Give the whole path of a folder.")
  const files: Files = new Map(), keep = sorter()
  const walk = (folder: string): void => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = folder ? `${folder}/${entry.name}` : entry.name
      if (passedOver(entry.name) || entry.name === "node_modules") continue
      if (entry.isDirectory()) walk(name)
      else if (keep.takes(name, entry.isSymbolicLink() ? "link" : entry.isFile() ? lstatSync(join(root, name)).size : "other")) files.set(name, readPlain(join(root, name), name))
    }
  }
  walk("")
  return { files, commit: null, belongs: true, skipped: keep.skipped, above: new Map() }
}

/** Decides for each name whether it is read, and remembers why not. */
function sorter(): { takes(name: string, size: number | "link" | "submodule" | "other"): boolean; skipped: Fetched["skipped"] } {
  const skipped: Fetched["skipped"] = []
  let files = 0, total = 0
  const no = (path: string, why: string): false => { skipped.push({ path, why }); return false }
  return {
    skipped,
    takes(name, size) {
      if (passedOver(name)) return false
      if (nameProblem(name)) return no(name, "its name cannot be used")
      if (size === "link") return no(name, "it is a link, and links are not followed")
      if (typeof size === "string") return no(name, "it is not an ordinary file")
      if (NO_TEXT.test(name)) return no(name, "it is not text that an agent could read")
      if (size > LARGEST) return no(name, "it has more than 1 MB")
      if (++files > MOST_FILES || (total += size) > MOST_BYTES) throw new SourceFault("this is too much to look at in one go", "Name one folder of it, for example …/tree/main/plugins/name.")
      return true
    },
  }
}
