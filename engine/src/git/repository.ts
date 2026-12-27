// The engine's hands on the repository. Reads any revision, compares what comes
// back from a Computer, and moves exactly one branch. Never the user's working
// tree, never a branch someone has open, never a hook.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import type { MergeResult, Millis, Patch, Repository } from "../contract"
import { oneLine } from "../text"
import { CommandError, locate, withScratch, type HostGit, type Scratch } from "./command"
import { collision, placeProblem, show } from "./names"
import { applyPatch, ConflictError, rebasePatch, treePatch, type Rebased } from "./patch"
import { ignoredPaths, listTree, loadTree, TreeError } from "./tree"

export type RepositoryOptions = {
  /** The user's repository. */
  repo: string
  /** The one branch this object may move. */
  branch: string
  /** Folder the engine owns, for temporary files. */
  work: string
  now: () => Millis
  /** Commit the branch starts at when it does not exist yet, or "HEAD" for what the user has open. Without it a missing branch is an error. */
  startAt?: string
}

export type Landing = Parameters<Repository["land"]>[0] & {
  /** Told the commit the branch is about to be moved to, before it happens. Whoever writes it down can later ask `holds` whether it did. */
  intended?(commit: string): void
}

export type HostRepository = Omit<Repository, "land"> & {
  readonly host: HostGit
  land(o: Landing): Promise<MergeResult>
  /** Whether this very commit is part of the branch. */
  holds(commit: string): Promise<boolean>
  /** The size of every file of a revision. Rejects, like `checkout`, with a TreeError that says which file the project has to change first. */
  sizes(revision: string): Promise<ReadonlyMap<string, number>>
  /** Which of these paths the folder's own .gitignore files leave out. */
  ignored(folder: string, paths: string[]): Promise<ReadonlySet<string>>
  /** Moves a patch from one revision to a newer one, or says which files conflict. */
  rebase(patch: Patch, from: string, onto: string): Promise<Rebased>
}

const STALE_LOCK_MS = 60_000

const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** Task names become trailers and branch names, so they are plain words. */
export function taskName(id: string): string {
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9_-]|\.(?=[A-Za-z0-9_-])){0,79}$/.test(id) || /\.lock$/.test(id)) throw new Error(`${show(id)} is not a valid task name.`)
  return id
}

export const commitId = (value: string) => {
  if (!COMMIT.test(value)) throw new Error(`${show(value)} is not a full commit id.`)
  return value
}

/** Trailers this engine writes on every commit. */
export type Landed = { commit: string; task: string; attempt: number }

export async function openRepository(o: RepositoryOptions): Promise<HostRepository> {
  const host = await locate(o.repo, o.work)
  const ref = `refs/heads/${o.branch}`
  const read = <T>(use: (git: Scratch) => Promise<T>) => withScratch(host, false, use)

  const tip = async (git: Scratch) => {
    const found = await git.refs(["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], { ok: [0, 1, 128] })
    return found.code === 0 ? found.out.toString("utf8").trim() : null
  }
  const mustTip = async (git: Scratch) => {
    const at = await tip(git)
    if (!at) throw new Error(`The branch ${show(o.branch)} does not exist in ${o.repo}.`)
    return at
  }

  await read(async (git) => {
    if ((await git.refs(["check-ref-format", ref], { ok: [0, 1] })).code) throw new Error(`${show(o.branch)} is not a valid branch name.`)
    if ((await git.refs(["symbolic-ref", "--quiet", ref], { ok: [0, 1, 128] })).code === 0) throw new Error(`The branch ${show(o.branch)} only points at another branch. Choose a real branch.`)
    await refuseOpenBranch(git, host, ref, o.branch)
    if (!(await tip(git)) && o.startAt) {
      const open = o.startAt === "HEAD" ? await git.refs(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], { ok: [0, 1, 128] }) : null
      if (open?.code) throw new Error(`${o.repo} has no commit yet, so there is nothing for the branch ${show(o.branch)} to start from.`)
      const start = commitId(open ? open.out.toString("utf8").trim() : o.startAt)
      await git.git(["cat-file", "-e", `${start}^{commit}`])
      await git.refs(["update-ref", "--no-deref", "-m", "daychain: start", ref, start, ""], { env: identity(o.now()) })
    }
    await mustTip(git)
  })

  const holds = async (git: Scratch, commit: string) =>
    (await git.code(["merge-base", "--is-ancestor", commitId(commit), await mustTip(git)], { ok: [0, 1, 128] })).code === 0

  /** The commit an earlier landing of this attempt made, if it is on the branch. Anybody can write the lines that name an attempt, so the change has to be the same too. */
  const landed = async (git: Scratch, from: string, { task, attempt, code }: Landing) => {
    const all = await readLanded(git, [from, `--grep=Task: ${task}`, "--fixed-strings"])
    for (const { commit, ...made } of all) if (made.task === task && made.attempt === attempt && (await treePatch(git, `${commit}^`, commit)).text === code.text) return commit
    return null
  }

  /** A git that was killed while it moved the branch leaves its lock behind, and then nobody can move it again. Moving takes milliseconds, so an old lock belongs to nobody. */
  const dropStaleLock = (): boolean => {
    const file = join(host.common, `${ref}.lock`), made = statSync(file, { throwIfNoEntry: false })?.mtimeMs
    if (made === undefined || Date.now() - made < STALE_LOCK_MS) return false
    rmSync(file, { force: true })
    return true
  }

  return {
    host,
    head: () => read(mustTip),

    checkout: (revision, patches, into) =>
      read(async (git) => {
        let tree = commitId(revision)
        for (const patch of patches) tree = await applyPatch(git, tree, patch)
        await safeFiles(git, tree)
        mkdirSync(into, { recursive: true })
        if (readdirSync(into).length) throw new Error(`The folder ${into} is not empty.`)
        await git.git(["read-tree", tree])
        await git.git(["checkout-index", "--all"], { worktree: into })
      }),

    sizes: (revision) => read(async (git) => new Map([...(await safeFiles(git, commitId(revision)))].filter(([, { mode }]) => mode.startsWith("100")).map(([path, { size }]) => [path, size]))),

    diff: (revision, folder) =>
      read(async (git) => {
        await loadTree(git, host.format, commitId(revision), folder)
        return treePatch(git, revision, (await git.git(["write-tree"])).toString("utf8").trim())
      }),

    holds: (commit) => read((git) => holds(git, commit)),
    ignored: (folder, paths) => (paths.length ? read((git) => ignoredPaths(git, folder, paths)) : Promise.resolve(new Set())),

    rebase: (patch, from, onto) => rebasePatch(host, patch, commitId(from), commitId(onto)),

    land: (landing) =>
      withScratch(host, true, async (git): Promise<MergeResult> => {
        const { task, attempt, title, model, judge, expected, tests, code } = landing
        taskName(task)
        if (!Number.isSafeInteger(attempt)) throw new Error("The attempt number is not valid.")
        commitId(expected)
        const earlier = await landed(git, await mustTip(git), landing)
        if (earlier) return { ok: true, commit: earlier }

        const env = identity(o.now())
        const trailers = `Task: ${task}\nAttempt: ${attempt}\nModel: ${oneLine(model, 120) || "unknown"}\n${judge ? `Judge: ${oneLine(judge, 200)}\n` : ""}`
        const commit = async (tree: string, parent: string, subject: string) =>
          (await git.git(["commit-tree", tree, "-p", parent, "-F", "-"], { input: `${task}: ${subject}\n\n${trailers}`, env })).toString("utf8").trim()
        let last = expected
        try {
          if (tests?.text) last = await commit(await applyPatch(git, last, tests), last, "tests")
          if (!code.text) throw new Error("The change is empty, so there is nothing to land.")
          // "#12" in a commit can close an issue once it is pushed, and a title is not allowed to do that.
          last = await commit(await applyPatch(git, last, code), last, oneLine(title.replace(/#(?=\d)/g, " no. "), 120) || "change")
        } catch (error) {
          if (error instanceof ConflictError) return { ok: false, reason: "conflict", detail: error.message }
          throw error
        }

        // Someone may have opened the branch since this object was made.
        await refuseOpenBranch(git, host, ref, o.branch)
        landing.intended?.(last)
        const move = () => git.refs(["update-ref", "--no-deref", "-m", `daychain: land ${task}`, ref, last, expected], { env })
        try {
          await move().catch((error) => { if (dropStaleLock()) return move(); throw error })
        } catch (error) {
          if (!(error instanceof CommandError)) throw error
          // Whatever git said, only the branch itself can say whether it moved.
          if (await holds(git, last)) return { ok: true, commit: last }
          const at = await mustTip(git)
          const same = await landed(git, at, landing)
          if (same) return { ok: true, commit: same }
          if (at !== expected) return moved(o.branch, expected, at)
          throw error
        }
        return { ok: true, commit: last }
      }),
  }
}

const moved = (branch: string, expected: string, now: string): MergeResult => ({
  ok: false,
  reason: "moved",
  detail: `${branch} was expected at ${expected.slice(0, 10)} but is at ${now.slice(0, 10)}.`,
})

export const identity = (at: Millis) => {
  const date = `@${Math.floor(at / 1000)} +0000`
  return {
    GIT_AUTHOR_NAME: "Daychain", GIT_AUTHOR_EMAIL: "daychain@localhost", GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_NAME: "Daychain", GIT_COMMITTER_EMAIL: "daychain@localhost", GIT_COMMITTER_DATE: date,
  }
}

/** Reads the engine's trailers from commits, newest first. Commits without them have an empty task. */
export async function readLanded(git: Scratch, range: string[]): Promise<Landed[]> {
  const field = (key: string) => `%(trailers:key=${key},valueonly,separator=%x00)`
  const out = (await git.git(["log", `--format=%H%x1f${field("Task")}%x1f${field("Attempt")}%x1e`, ...range])).toString("utf8")
  return out.split("\x1e").map((record) => record.trim()).filter(Boolean).map((record) => {
    const [commit, task, attempt] = record.split("\x1f")
    return { commit: commit!, task: (task ?? "").trim(), attempt: Number((attempt ?? "").trim() || NaN) }
  })
}

/** Every file of a revision, once it is sure that all of them can be written to this machine without harm. */
async function safeFiles(git: Scratch, tree: string) {
  const files = await listTree(git, tree)
  for (const [path, entry] of files) {
    const problem = placeProblem(path)
    if (problem) throw new TreeError(`${problem} Rename it in the project first, and commit that.`)
    if (entry.mode === "120000" && !staysInside(path, (await git.git(["cat-file", "blob", entry.id])).toString("utf8")))
      throw new TreeError(`${show(path)} is a link that leaves the project folder. Remove it from the project first, and commit that.`)
  }
  const clash = collision(files.keys())
  if (clash) throw new TreeError(`${clash} Rename one of them in the project first, and commit that.`)
  return files
}

/**
 * A link may go up only at the start of its target, and not past the project
 * folder. Each link then lands inside, so a chain of them does too.
 */
function staysInside(path: string, target: string): boolean {
  const [, up = "", down = ""] = /^((?:\.\.\/)*(?:\.\.$)?)(.*)$/s.exec(target) ?? []
  const depth = path.split("/").length - 1
  return !target.startsWith("/") && up.split("..").length - 1 <= depth && !down.split("/").includes("..")
}

/** Moving a branch that is open in a working tree would make that tree look changed, so it is refused. */
async function refuseOpenBranch(git: Scratch, host: HostGit, ref: string, branch: string): Promise<void> {
  const open = (await git.refs(["worktree", "list", "--porcelain", "-z"])).out.toString("utf8").split("\0").includes(`branch ${ref}`)
  // During a rebase git lists no branch, but writes the branch back at the end.
  const linked = join(host.common, "worktrees")
  const folders = [host.common, ...(existsSync(linked) ? readdirSync(linked).map((name) => join(linked, name)) : [])]
  const rebasing = folders.some((folder) => ["rebase-merge/head-name", "rebase-apply/head-name"].some((file) => existsSync(join(folder, file)) && readFileSync(join(folder, file), "utf8").trim() === ref))
  if (open || rebasing) throw new Error(`The branch ${show(branch)} is open in a working folder. The engine only moves a branch that nobody has open.`)
}
