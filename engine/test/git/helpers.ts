// Throwaway repositories for tests. Nothing here touches a real project.

import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { openRepository, type HostRepository } from "../../src/git/repository"

export type Bench = {
  dir: string
  repo: string
  work: string
  git(...args: string[]): string
  write(files: Record<string, string | Uint8Array>): void
  commit(message: string, files?: Record<string, string | Uint8Array>): string
  open(branch?: string, startAt?: string): Promise<HostRepository>
  close(): void
}

export const NOW = Date.UTC(2026, 0, 2, 3, 4, 5)

export function writeFiles(root: string, files: Record<string, string | Uint8Array>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
}

/** A repository with `main` open and a separate branch `agents` for the engine. */
export function bench(files: Record<string, string | Uint8Array> = { "a.txt": "one\ntwo\nthree\n" }, init: string[] = []): Bench {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "daychain-git-")))
  const repo = join(dir, "repo")
  mkdirSync(repo)
  const env = {
    PATH: process.env.PATH!, HOME: dir, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Person", GIT_AUTHOR_EMAIL: "person@example.test", GIT_COMMITTER_NAME: "Person", GIT_COMMITTER_EMAIL: "person@example.test",
  }
  const git = (...args: string[]) => {
    const r = Bun.spawnSync(["git", ...args], { cwd: repo, env })
    if (r.exitCode) throw new Error(`git ${args.join(" ")}: ${r.stderr}`)
    return r.stdout.toString().trimEnd()
  }
  const write = (more: Record<string, string | Uint8Array>) => writeFiles(repo, more)
  const commit = (message: string, more: Record<string, string | Uint8Array> = {}) => {
    write(more)
    git("add", "-A", "-f")
    git("commit", "-q", "--no-verify", "--allow-empty", "-m", message)
    return git("rev-parse", "HEAD")
  }
  git("init", "-q", "-b", "main", ...init)
  commit("start", files)
  git("branch", "agents")
  const work = join(dir, "work")
  return {
    dir, repo, work, git, write, commit,
    open: (branch = "agents", startAt) => openRepository({ repo, branch, work, now: () => NOW, startAt }),
    close: () => rmSync(dir, { recursive: true, force: true }),
  }
}
