// The only place that starts git. A repository's own configuration can name
// programs to run (filters, diff drivers, credential helpers, rewritten remote
// addresses), so work happens through a private, throwaway git directory that
// borrows the repository's objects and never reads its configuration.

import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

export type RunOptions = {
  input?: Uint8Array | string
  /** Exit codes that are answers and not failures. Default: only 0. */
  ok?: number[]
  timeoutMs?: number
  maxBytes?: number
  /** Added to the environment. Never shown in errors. */
  env?: Record<string, string>
}

export type RunResult = { code: number; out: Buffer; err: string }

/** A failed command. `detail` is the program's own words, shortened. */
export class CommandError extends Error {
  constructor(readonly what: string, readonly detail: string) {
    super(detail ? `${what}: ${detail}` : what)
  }
}

const MINUTE = 60_000
const OUTPUT = 256 * 1024 * 1024

/** Runs one trusted host program with an argument array, a fixed environment, a time limit and an output limit. */
export async function run(command: string[], cwd: string, env: Record<string, string>, o: RunOptions = {}): Promise<RunResult> {
  const what = `${command[0]!.split("/").pop()} ${command.slice(1).find((a) => /^[a-z][a-z-]*$/.test(a)) ?? ""}`.trim()
  const child = Bun.spawn(command, {
    cwd,
    env: { ...env, ...o.env },
    stdin: o.input === undefined ? "ignore" : Buffer.from(o.input as string),
    stdout: "pipe",
    stderr: "pipe",
  })
  let stopped = ""
  const stop = (why: string) => {
    stopped ||= why
    child.kill("SIGKILL")
  }
  const timer = setTimeout(() => stop("it took too long"), o.timeoutMs ?? 5 * MINUTE)
  const collect = async (stream: ReadableStream<Uint8Array>, limit: number) => {
    const parts: Uint8Array[] = []
    let size = 0
    for await (const part of stream) {
      size += part.byteLength
      if (size > limit) stop("it produced too much output")
      else parts.push(part)
    }
    return Buffer.concat(parts)
  }
  try {
    const [out, err, code] = await Promise.all([collect(child.stdout, o.maxBytes ?? OUTPUT), collect(child.stderr, 4 * 1024 * 1024), child.exited])
    if (stopped) throw new CommandError(`${what} was stopped because ${stopped}`, "")
    const text = err.toString("utf8").trim()
    if (!(o.ok ?? [0]).includes(code)) throw new CommandError(`${what} failed`, text.slice(0, 600))
    return { code, out, err: text }
  } finally {
    clearTimeout(timer)
  }
}

/** Where a repository keeps its objects and branches, and where the engine may put temporary files. */
export type HostGit = { bin: string; common: string; work: string; format: "sha1" | "sha256" }

/** Nothing is inherited except the search path, so no variable set by the user or a repository changes what git does. */
export const environment = (home: string): Record<string, string> => ({
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: home,
  LC_ALL: "C",
  TZ: "UTC0",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_ATTR_NOSYSTEM: "1",
  GIT_TERMINAL_PROMPT: "0",
  GIT_ASKPASS: "/usr/bin/false",
  SSH_ASKPASS: "/usr/bin/false",
  GIT_SSH_COMMAND: "/usr/bin/false",
  GIT_ALLOW_PROTOCOL: "none",
  GIT_NO_LAZY_FETCH: "1",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_LITERAL_PATHSPECS: "1",
})

/** Older versions have not been tried. Debian 13 has 2.47, Ubuntu 24.04 has 2.43. */
const NEEDED = [2, 40]

/** Why this git cannot be used, or null. Said once at the start, because the first merge would be a bad moment to find out. */
export function tooOld(answer: string): string | null {
  const found = /\d+\.\d+(\.\d+)*/.exec(answer)?.[0], [major = 0, minor = 0] = (found ?? "").split(".").map(Number)
  if (major > NEEDED[0]! || (major === NEEDED[0] && minor >= NEEDED[1]!)) return null
  return `Git ${found ?? "of an unknown version"} is installed, and ${NEEDED.join(".")} or newer is needed. Update git and start again.`
}

/** Finds a repository from its folder. `work` is a folder the engine owns, for temporary files only. */
export async function locate(repo: string, work: string): Promise<HostGit> {
  const bin = Bun.which("git", { PATH: process.env["PATH"] ?? "" })
  if (!bin) throw new Error("Git is not installed on this machine.")
  mkdirSync(work, { recursive: true, mode: 0o700 })
  const home = mkdtempSync(join(realpathSync(work), "find-"))
  try {
    const old = tooOld((await run([bin, "version"], home, environment(home))).out.toString("utf8"))
    if (old) throw new Error(old)
    const asked = await run([bin, "rev-parse", "--path-format=absolute", "--git-common-dir", "--show-object-format"], resolve(repo), environment(home))
    const [common, format] = asked.out.toString("utf8").trimEnd().split("\n")
    if (!common || (format !== "sha1" && format !== "sha256")) throw new Error("Git did not say where the repository is.")
    return { bin, common: realpathSync(common), work: realpathSync(work), format }
  } catch (cause) {
    throw new Error(`${repo} cannot be used as a git repository. ${cause instanceof Error ? cause.message : ""}`.trim())
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

export type GitOptions = RunOptions & {
  /** Folder git treats as the working tree. Without it git has none. */
  worktree?: string
}

/** One operation's private git directory. */
export type Scratch = {
  dir: string
  /** Folder new objects are written to. */
  objects: string
  env: Record<string, string>
  /** Reads objects and works on trees. Never reads the repository's configuration or branches. */
  git(args: string[], o?: GitOptions): Promise<Buffer>
  code(args: string[], o?: GitOptions): Promise<RunResult>
  /** Reads or moves the repository's own branches. Hooks stay off. */
  refs(args: string[], o?: RunOptions): Promise<RunResult>
}

// Attributes in the repository may convert line endings, run filters or expand
// keywords. This file has the last word, so files are written byte for byte.
const ATTRIBUTES = "* -text !eol -filter -ident -working-tree-encoding -export-ignore -export-subst\n"

const CONFIG = `	bare = true
	hooksPath = HOOKS
	attributesFile = /dev/null
	excludesFile = /dev/null
	fsmonitor = false
	untrackedCache = false
	autocrlf = false
	symlinks = true
	fileMode = true
	ignoreCase = false
	precomposeUnicode = false
	protectHFS = true
	protectNTFS = true
	quotePath = false
[gc]
	auto = 0
[maintenance]
	auto = false
[commit]
	gpgSign = false
[submodule]
	recurse = false
[credential]
	helper =
`

const quoted = (path: string) => `"${path.replace(/[\\"]/g, "\\$&")}"`

/**
 * Runs `use` with a private git directory and removes it afterwards.
 * `keep` writes new objects into the repository, which landing needs; everything else leaves no trace there.
 */
export async function withScratch<T>(host: HostGit, keep: boolean, use: (scratch: Scratch) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(host.work, "git-"))
  try {
    for (const name of ["objects/info", "objects/pack", "refs", "info", "no-hooks", "home", "empty"]) mkdirSync(join(dir, name), { recursive: true })
    chmodSync(join(dir, "no-hooks"), 0o500)
    const extensions = host.format === "sha256" ? "[extensions]\n\tobjectFormat = sha256\n" : ""
    const version = host.format === "sha256" ? 1 : 0
    writeFileSync(join(dir, "HEAD"), "ref: refs/heads/none\n")
    writeFileSync(join(dir, "config"), `[core]\n\trepositoryFormatVersion = ${version}\n${CONFIG.replace("HOOKS", quoted(join(dir, "no-hooks")))}${extensions}`)
    writeFileSync(join(dir, "info/attributes"), ATTRIBUTES)
    const theirs = join(host.common, "objects")
    const own = join(dir, "objects")
    const base = environment(join(dir, "home"))
    const env: Record<string, string> = {
      ...base,
      GIT_DIR: dir,
      GIT_INDEX_FILE: join(dir, "index"),
      GIT_OBJECT_DIRECTORY: keep ? theirs : own,
      ...(keep ? {} : { GIT_ALTERNATE_OBJECT_DIRECTORIES: quoted(theirs) }),
      ...(existsSync(join(host.common, "shallow")) ? { GIT_SHALLOW_FILE: join(host.common, "shallow") } : {}),
    }
    const code = (args: string[], o: GitOptions = {}) =>
      run([host.bin, ...args], o.worktree ?? join(dir, "empty"), o.worktree ? { ...env, GIT_WORK_TREE: o.worktree } : env, o)
    return await use({
      dir,
      objects: keep ? theirs : own,
      env,
      code,
      git: async (args, o) => (await code(args, o)).out,
      refs: (args, o) => run([host.bin, "-c", `core.hooksPath=${join(dir, "no-hooks")}`, "-c", "core.fsmonitor=false", ...args], join(dir, "empty"), { ...base, GIT_DIR: host.common }, o),
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
