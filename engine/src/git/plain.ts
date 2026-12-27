// Git for folders that are only read, and for the engine's own memory folder,
// without anything a repository or this machine's settings could add. Changes to
// a project's repository go through repository.ts instead.

import { environment, run } from "./command"

export type Git = (args: string[], input?: string) => Promise<Uint8Array>

export function git(repo: string, identity: { name: string; email: string } | null = null): Git {
  const settings = ["core.hooksPath=/dev/null", "core.fsmonitor=false", "core.quotePath=false", "core.autocrlf=false", "commit.gpgSign=false", "gc.auto=0"]
  if (identity) settings.push(`user.name=${identity.name}`, `user.email=${identity.email}`)
  const env = { ...environment("/var/empty"), GIT_NO_REPLACE_OBJECTS: "1" }
  return async (args, input) => (await run(["git", "--no-pager", ...settings.flatMap(setting => ["-c", setting]), ...args], repo, env, input === undefined ? {} : { input })).out
}
