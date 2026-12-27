// A factory with a repository of its own is written down there: what agents are
// told, which models they use and what they may do. No engine works in it.

import { realpathSync } from "node:fs"
import { isAbsolute, join, relative, sep } from "node:path"

const inside = (folder: string, path: string): boolean => { const way = relative(folder, path); return way === "" || (way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way)) }

/** Whether this project holds the factory's files: the same repository, also through a linked working folder, or one folder inside the other. */
export async function holdsFactory(tree: string, repo: string, common: string): Promise<boolean> {
  const factory = realpathSync(tree), project = realpathSync(repo)
  if (inside(project, factory) || inside(factory, project)) return true
  const asked = Bun.spawnSync(["git", "-C", factory, "rev-parse", "--git-common-dir"], { env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, stderr: "ignore" })
  // Not a repository at all, so it cannot be the project's.
  if (asked.exitCode !== 0) return false
  const found = asked.stdout.toString().trim()
  return realpathSync(isAbsolute(found) ? found : join(factory, found)) === realpathSync(common)
}
