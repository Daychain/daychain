// Work that comes from outside the engine or goes out to somebody, in the
// project's own repository: reading what a person or their program began, laying
// out the work so far for whoever takes a piece, and turning a merged change
// around. Nobody's branch is moved here, and none is ever overwritten.

import type { Base, Id, Millis, Patch } from "../contract"
import { withScratch, type HostGit, type Scratch } from "./command"
import { show } from "./names"
import { applyPatch, ConflictError, rebasePatch, treePatch } from "./patch"
import { commitId, identity, readLanded, taskName } from "./repository"

export type Read = { ok: true; base: string; patch: Patch } | { ok: false; why: string }
const no = (why: string): Read => ({ ok: false, why })

const nameOf = (branch: string): string | null => (/^[^\s~^:?*[\\\0-\x1f\x7f-]?[^\s~^:?*[\\\0-\x1f\x7f]{0,199}$/.test(branch) && !branch.includes("..") && !branch.startsWith("refs/") ? `refs/heads/${branch}` : null)
async function tipOf(git: Scratch, branch: string): Promise<string | null> {
  const ref = nameOf(branch), found = ref ? await git.refs(["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], { ok: [0, 1, 128] }) : null
  return found?.code === 0 ? found.out.toString("utf8").trim() : null
}

/** Where the way to this commit left the engine's own branch. Null when the two have nothing in common. */
async function leftAt(git: Scratch, commit: string, head: string): Promise<string | null> {
  const shared = await git.code(["merge-base", commit, commitId(head)], { ok: [0, 1] }), base = shared.out.toString("utf8").trim()
  return shared.code || !base ? null : base
}

/**
 * All that was changed outside since it left the engine's own branch, `head`, and the commit where that was. So it still can be used
 * when the branch on which somebody worked is gone.
 */
export function readOutside(host: HostGit, given: Base, head: string): Promise<Read> {
  return withScratch(host, false, async git => {
    if ("branch" in given) {
      const tip = await tipOf(git, String(given.branch))
      if (!tip) return no(`There is no branch ${show(String(given.branch))} in the project's repository.`)
      const base = await leftAt(git, tip, head)
      return base ? { ok: true, base, patch: await treePatch(git, base, tip) } : no(`The branch ${show(given.branch)} has nothing in common with the one that the factory works on.`)
    }
    if (typeof given.patch !== "string" || !given.patch.trim()) return no("The patch is empty.")
    if (given.commit !== undefined && (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(given.commit) || (await git.code(["cat-file", "-e", `${given.commit}^{commit}`], { ok: [0, 1, 128] })).code)) return no("The commit on which the patch was made is not in the project's repository. Send it as a branch, or say what was made in words.")
    const on = given.commit ?? head, base = await leftAt(git, on, head)
    if (!base) return no("The commit on which the patch was made has nothing in common with the branch that the factory works on.")
    try {
      // Whatever git wrote the patch, the engine keeps it in the one form that it reads itself.
      await git.git(["read-tree", on])
      const applied = await git.code(["apply", "--cached", "--whitespace=nowarn", "-"], { input: given.patch.endsWith("\n") ? given.patch : `${given.patch}\n`, ok: [0, 1, 128] })
      if (applied.code) return no(`The patch does not fit ${given.commit ? `the commit ${on.slice(0, 10)}` : "the branch as it is now"}. ${applied.err.replace(/^error: /gm, "").slice(0, 300)}`)
      const patch = await treePatch(git, base, (await git.git(["write-tree"])).toString("utf8").trim())
      // It also has to come out the same again, without links and special files.
      await applyPatch(git, base, patch)
      return { ok: true, base, patch }
    } catch (error) { return no(`The patch cannot be used. ${error instanceof Error ? error.message : String(error)}`) }
  })
}

/** Where a branch is now, or null when it is gone. */
export const tipIn = (host: HostGit, branch: string): Promise<string | null> => withScratch(host, false, git => tipOf(git, branch))

/** What takes a merged change out of the branch as it is now. With conflicts it is the change as it would have been without what came later. */
export async function reverseOf(host: HostGit, landed: { task: Id; commit: string }, head: string): Promise<{ base: string; patch: Patch; conflicts: string[] }> {
  const back = await withScratch(host, false, async git => {
    // The tests of a task lie in a commit of their own right before its code.
    const [last, before] = await readLanded(git, ["-2", commitId(landed.commit)]), first = before && last && before.task === landed.task && before.attempt === last.attempt ? before.commit : landed.commit
    return treePatch(git, landed.commit, `${first}^`)
  })
  if (landed.commit === head) return { base: head, patch: back, conflicts: [] }
  const moved = await rebasePatch(host, back, landed.commit, commitId(head))
  return moved.ok ? { base: head, patch: moved.patch, conflicts: [] } : { base: landed.commit, patch: back, conflicts: moved.conflicts.map(item => item.path) }
}

/** Lays the work so far on a new branch, for whoever goes on with it by hand. A name that is taken gets a number, so nobody's work is ever written over. */
export function layOut(host: HostGit, o: { piece: Id; head: string; patches: Patch[]; now: Millis }): Promise<{ branch: string; commit: string }> {
  const name = `daychain-${taskName(o.piece)}`
  return withScratch(host, true, async git => {
    let commit = commitId(o.head)
    for (const patch of o.patches) if (patch.files.length) try {
      const tree = await applyPatch(git, commit, patch)
      commit = (await git.git(["commit-tree", tree, "-p", commit, "-F", "-"], { input: `${o.piece}: the work so far\n`, env: identity(o.now) })).toString("utf8").trim()
    } catch (error) { if (!(error instanceof ConflictError)) throw error }
    for (let n = 1; ; n++) {
      const branch = n === 1 ? name : `${name}-${n}`, at = await tipOf(git, branch)
      if (at === commit) return { branch, commit }
      if (at) continue
      await git.refs(["update-ref", "--no-deref", "-m", `daychain: ${o.piece} is taken`, `refs/heads/${branch}`, commit, ""], { env: identity(o.now) })
      return { branch, commit }
    }
  })
}
