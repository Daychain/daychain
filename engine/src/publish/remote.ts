// Pushing. Works from the private git directory, so the user's repository gets
// no remote, no branch and no setting from it, and its own settings (rewritten
// addresses, credential helpers, a pre-push hook) have no say.

import { CommandError, withScratch, type HostGit, type Scratch } from "../git/command"
import { readLanded, type Landed } from "../git/repository"
import { ForgeError, type PushTarget } from "./forge"

export interface Remote {
  /** Every branch on the forge and the commit it points at. */
  branches(): Promise<Map<string, string>>
  /** Commits reachable from `head` and not from `known`. Known commits that are not on this machine are skipped. */
  outgoing(head: string, known: string[]): Promise<Landed[]>
  /** Of these commits, the ones this machine has. */
  local(commits: string[]): Promise<string[]>
  /** Moves a branch on the forge from `expected` (null: must not exist) to `commit`. False when it points elsewhere. */
  push(commit: string, branch: string, expected: string | null): Promise<boolean>
}

const SLOW = 10 * 60_000

export function createRemote(host: HostGit, target: () => Promise<PushTarget>): Remote {
  /** Runs one git command that talks to the forge. The credential travels in the environment, never in the arguments. */
  async function online(git: Scratch, args: (url: string) => string[], changes: boolean): Promise<string> {
    const { url, header } = await target()
    const settings: [string, string][] = [["http.followRedirects", "false"], ...(header ? [["http.extraHeader", header] as [string, string]] : [])]
    const env: Record<string, string> = { GIT_ALLOW_PROTOCOL: new URL(url).protocol.slice(0, -1), GIT_CONFIG_COUNT: String(settings.length) }
    settings.forEach(([key, value], i) => {
      env[`GIT_CONFIG_KEY_${i}`] = key
      env[`GIT_CONFIG_VALUE_${i}`] = value
    })
    try {
      return (await git.code(args(url), { env, timeoutMs: SLOW })).out.toString("utf8")
    } catch (error) {
      if (!(error instanceof CommandError)) throw error
      if (/stale info|\[rejected\]|\[remote rejected\]/.test(error.detail)) throw new ForgeError("refused", "The forge refused the push. A rule on the branch may forbid it.")
      if (/Authentication failed|could not read Username|returned error: 40[13]/.test(error.detail)) throw new ForgeError("auth", "Could not push: the credential is refused.")
      if (/not found|does not appear to be a git repository/i.test(error.detail)) throw new ForgeError("missing", "Could not push: the repository does not exist, or the credential may not see it.")
      throw new ForgeError(changes ? "lost" : "unreachable", "Could not reach the repository on the forge.")
    }
  }

  const branches = (git: Scratch) =>
    online(git, (url) => ["ls-remote", "--refs", "--", url, "refs/heads/*"], false).then(
      (out) => new Map(out.split("\n").filter(Boolean).map((line) => [line.slice(line.indexOf("\t") + "refs/heads/".length + 1), line.slice(0, line.indexOf("\t"))] as [string, string])),
    )
  const local = async (git: Scratch, commits: string[]) => {
    if (!commits.length) return []
    const answers = (await git.git(["cat-file", "--batch-check=%(objecttype)"], { input: commits.map((id) => `${id}\n`).join("") })).toString("utf8").split("\n")
    return commits.filter((_, i) => answers[i] === "commit")
  }

  return {
    branches: () => withScratch(host, false, branches),
    local: (commits) => withScratch(host, false, (git) => local(git, commits)),
    outgoing: (head, known) =>
      withScratch(host, false, async (git) => {
        const have = await local(git, known)
        return readLanded(git, [head, ...(have.length ? ["--not", ...have] : []), "--"])
      }),
    push: (commit, branch, expected) =>
      withScratch(host, false, async (git) => {
        try {
          // The lease makes the forge itself compare at the moment of the move.
          await online(git, (url) => ["push", "--quiet", "--no-verify", "--no-signed", "--no-follow-tags", "--recurse-submodules=no", `--force-with-lease=refs/heads/${branch}:${expected ?? ""}`, "--", url, `${commit}:refs/heads/${branch}`], true)
        } catch (error) {
          // After a lost answer or a race the branch itself tells what happened.
          const now = (await branches(git)).get(branch) ?? null
          if (now === commit) return true
          if (now !== expected) return false
          throw error
        }
        return true
      }),
  }
}
