// Gets a shared source from git as data. Nothing is ever checked out, and nothing
// that belongs to the source can run: no hook, no filter, no submodule and no
// setting of its repository. Its files go straight from git's objects into memory.

import { existsSync, lstatSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CommandError, environment, run, type RunOptions } from "../../engine/src/git/command"
import { collision, nameProblem } from "../../engine/src/git/names"
import type { Places, Problem } from "./contract"
import { counter, type Files, FilesFault, passedOver, readFolder } from "./files"
import type { Named } from "./library"
import { searchPath } from "./site"

export class FetchFault extends Error {
  constructor(what: string, readonly fix: string) { super(what) }
  get problem(): Problem { return { level: "error", file: null, line: null, what: this.message, fix: this.fix, spec: "4.1" } }
}

const COMMIT = /^[0-9a-f]{40}([0-9a-f]{24})?$/
/** Kept away from every repository, the private one here included. */
const SETTINGS = ["core.hooksPath=/dev/null", "core.fsmonitor=false", "credential.helper=", "http.followRedirects=false", "fetch.recurseSubmodules=false", "submodule.recurse=false", "maintenance.auto=false", "gc.auto=0", "protocol.version=2", "core.logAllRefUpdates=false"]
const LONGEST = 3 * 60_000
/** Enough for the names of all the files a source may have. */
const LIST_BYTES = 6 * 1024 * 1024

export type Fetched = { files: Files; commit: string | null; /** What the name in the import points at now, when that is another commit. Null when there is no such name any more. */ now?: string | null }

/** `commit` asks for exactly that one, whatever the name points at now. No program of `project` is ever started. */
export async function fetchSource({ source, path, ref }: Named, places: Places, commit: string | null, project: string): Promise<Fetched> {
  const place = places.repositories[source], own = `${source}${path ? ` (${path})` : ""}`
  if (place && !lstatSync(place, { throwIfNoEntry: false })?.isDirectory()) throw new FetchFault(`the folder ${place} for ${source} is not there`, `Say where it is now: daychain place ${source} <folder>.`)
  if (place && !existsSync(join(place, ".git"))) {
    const parts = path.split("/")
    if (!parts.every((_, index) => lstatSync(join(place, ...parts.slice(0, index + 1)), { throwIfNoEntry: false })?.isDirectory())) throw new FetchFault(`${own} has no folder "${path}"`, "Correct path in the import. Links are not followed.")
    return { files: checked(readFolder(join(place, path)), own), commit: null }
  }
  const PATH = searchPath(process.env["PATH"], project), program = Bun.which("git", { PATH, cwd: "/" })
  if (!program) throw new FetchFault("Git is not installed on this machine", "Install it, then try again.")

  const url = place ? `file://${encodeURI(place)}` : addressOf(source), dir = mkdtempSync(join(tmpdir(), "daychain-")), env = { ...environment(dir), PATH, GIT_ALLOW_PROTOCOL: place ? "file" : "https", GIT_NO_REPLACE_OBJECTS: "1", GIT_CEILING_DIRECTORIES: tmpdir() }
  const git: Git = async (args, options) => (await run([program, "--no-pager", ...SETTINGS.flatMap(item => ["-c", item]), ...args], dir, env, { timeoutMs: LONGEST, ...options })).out
  try {
    const named = ref !== null && COMMIT.test(ref) ? ref : await tip(git, url, ref), want = commit ?? named
    if (!want) throw new FetchFault(ref === null ? `${own} is empty` : `${own} has no branch or tag "${ref}"`, "Name one that exists, or a whole commit of 40 characters.")
    await git(["init", "--quiet", "--bare", "--template=", ...(want.length === 64 ? ["--object-format=sha256"] : []), dir])
    await git(["fetch", "--quiet", "--depth=1", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", url, want])
    return { files: checked(await contents(git, want, path, own), own), commit: want, ...(want === named ? {} : { now: named }) }
  } catch (error) {
    if (!(error instanceof CommandError)) throw error
    if (error.message.includes("too much output")) throw new FetchFault(`${own} has too many files`, "A shared source may have 5,000 files and 32 MB. Name the folder with the shared parts as path.")
    const why = /could not read Username|Authentication failed|terminal prompts disabled|403|401/i.test(error.detail) ? "is private or does not exist" : /not our ref|unadvertised|no such remote ref|not found|does not appear to be a git/i.test(error.detail) ? `does not have ${commit ? `the commit ${commit.slice(0, 12)}` : "what the import asks for"}, or does not exist` : `could not be read: ${error.detail.split("\n")[0] || error.what}`
    throw new FetchFault(`${source} ${why}`, `Daychain uses no sign-in to get shared parts. For a private one, clone it yourself and say where it is: daychain place ${source} <folder>.`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

function addressOf(source: string): string {
  const colon = source.indexOf(":"), host = source.slice(0, colon), parts = source.slice(colon + 1).split("/").map(encodeURIComponent)
  if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(host)) throw new FetchFault(`"${host}" is not the address of a code forge`, "Write the source as github.com:owner/repository@version.")
  return host === "dev.azure.com" ? `https://${host}/${parts.slice(0, -1).join("/")}/_git/${parts.at(-1)}` : `https://${host}/${parts.join("/")}.git`
}

type Git = (args: string[], options?: RunOptions) => Promise<Buffer>

/** What a branch or a tag points at now. A branch wins over a tag of the same name. */
async function tip(git: Git, url: string, ref: string | null): Promise<string | null> {
  const wanted = ref === null ? ["HEAD"] : [`refs/heads/${ref}`, `refs/tags/${ref}^{}`, `refs/tags/${ref}`]
  const found = new Map((await git(["ls-remote", "--quiet", url, ...wanted])).toString("utf8").split("\n").map(line => line.split("\t") as [string, string]).map(([id, name]) => [name, id]))
  return wanted.map(name => found.get(name)).find(id => id && COMMIT.test(id)) ?? null
}

async function contents(git: Git, commit: string, path: string, own: string): Promise<Files> {
  const list = await git(["ls-tree", "-r", "-z", "--long", "--full-tree", commit, ...(path ? ["--", `${path}/`] : [])], { maxBytes: LIST_BYTES }), wanted: { name: string; id: string }[] = [], count = counter()
  for (const line of list.toString("utf8").split("\0").filter(Boolean)) {
    const [, mode, type, id, size, full] = /^(\d+) (\w+) ([0-9a-f]+) +(\d+|-)\t([\s\S]+)$/.exec(line)!, name = path ? full!.slice(path.length + 1) : full!
    if (mode === "120000") throw new FilesFault(full!, "is a link", "The shared source has to hold the file itself. Links are not followed")
    if (type !== "blob") throw new FilesFault(full!, "is a submodule", "The shared source has to hold the files itself. Submodules are not fetched")
    if (passedOver(name)) continue
    count(full!, Number(size))
    wanted.push({ name, id: id! })
  }
  if (!wanted.length) throw new FetchFault(path ? `${own} has no folder "${path}"` : `${own} is empty`, "Correct path in the import.")
  const files: Files = new Map(), all = await git(["cat-file", "--batch"], { input: wanted.map(item => `${item.id}\n`).join("") })
  let at = 0
  for (const { name } of wanted) {
    const end = all.indexOf(10, at), size = Number(all.subarray(at, end).toString().split(" ")[2])
    files.set(name, new Uint8Array(all.subarray(end + 1, end + 1 + size)))
    at = end + 1 + size + 1
  }
  return files
}

/** Names that would be written somewhere else, or would be one file on some computers. */
function checked(files: Files, own: string): Files {
  const wrong = [...files.keys()].map(nameProblem).find(problem => problem !== null) ?? collision(files.keys())
  if (wrong) throw new FetchFault(`${own} has a file name that cannot be used: ${wrong}`, "This has to be put right in the shared source.")
  return files
}
