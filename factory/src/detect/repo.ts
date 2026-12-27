// A repository as a list of files. It is read and never run: no program is
// started, no link is followed, and a file that may hold secrets is not opened.

import { type Dirent, lstatSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const skipped = new Set(["node_modules", "bower_components", "vendor", "target", "dist", "build", "out", "obj", "coverage", "deps", "_build", "venv", "__pycache__", "site-packages", "Pods", "DerivedData"])
/** Folders with a dot that say how a project is built. */
const read = new Set([".mvn", ".yarn"])
const mostFiles = 5_000
const mostBytes = 1_000_000

export type Repo = {
  /** Paths from the root, sorted, the shallow ones first. */
  files: string[]
  has(path: string): boolean
  /** Null when there is no such file, or when it is a link or too large. */
  text(path: string): string | null
  /** Files whose whole path fits the pattern. */
  find(pattern: string): string[]
  /** The same repository seen from one of its folders. */
  at(folder: string): Repo
}

export function openRepo(root: string): Repo {
  const files: string[] = []
  let level = [""]
  while (level.length && files.length < mostFiles) {
    const next: string[] = []
    for (const folder of level) {
      let entries: Dirent[]
      try { entries = readdirSync(join(root, folder), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)) } catch { continue }
      for (const entry of entries) {
        const path = folder ? `${folder}/${entry.name}` : entry.name
        if (entry.isFile()) files.push(path)
        else if (entry.isDirectory() && !skipped.has(entry.name) && (!entry.name.startsWith(".") || read.has(entry.name)) && path.split("/").length <= 6) next.push(path)
      }
    }
    level = next
  }
  return view(root, files.slice(0, mostFiles))
}

function view(root: string, files: string[]): Repo {
  const known = new Set(files)
  return {
    files,
    has: path => known.has(path),
    text(path) {
      if (!known.has(path)) return null
      const file = join(root, path), info = lstatSync(file)
      return info.isFile() && info.size <= mostBytes ? readFileSync(file, "utf8").replace(/^\uFEFF/, "") : null
    },
    find(pattern) {
      const glob = new Bun.Glob(pattern)
      return files.filter(file => glob.match(file))
    },
    at: folder => view(join(root, folder), files.filter(file => file.startsWith(`${folder}/`)).map(file => file.slice(folder.length + 1))),
  }
}

type Fields = Record<string, unknown>
export const fields = (value: unknown): Fields => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Fields : {})
export const words = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [])

/** An unreadable file counts as empty: the person fixes it with the tool it belongs to, not with this one. */
export const parsed = (repo: Repo, path: string): Fields => (repo.has(path) && parse(repo, path)) || {}
/** Null when it cannot be read. */
export function parse(repo: Repo, path: string): Fields | null {
  const text = repo.text(path)
  if (text === null) return null
  try {
    return fields(/\.ya?ml$/.test(path) ? Bun.YAML.parse(text) : path.endsWith(".toml") || path === "Pipfile" ? Bun.TOML.parse(text) : Bun.JSONC.parse(text))
  } catch { return null }
}

/** The version of a tool as written for asdf or mise, for example pinned(repo, "nodejs", "node"). */
export function pinned(repo: Repo, ...names: string[]): string | null {
  for (const line of (repo.text(".tool-versions") ?? "").split("\n")) {
    const [name, version] = line.trim().split(/\s+/)
    if (version && names.includes(name!)) return number(version)
  }
  for (const file of ["mise.toml", ".mise.toml"]) {
    const tools = fields(parsed(repo, file).tools)
    for (const name of names) {
      const tool = tools[name], version = typeof tool === "string" ? tool : fields(tool).version
      if (typeof version === "string") return number(version)
    }
  }
  return null
}

/** The first version number in a text: "v20.11.0" and "~> 20.11" give "20.11.0" and "20.11". */
export const number = (text: string | null | undefined): string | null => /\d+(\.\d+){0,2}/.exec(text ?? "")?.[0] ?? null
/** The first `parts` of a version: major("3.12.4", 2) is "3.12". */
export const major = (version: string, parts = 1): string => version.split(".").slice(0, parts).join(".")

/** The first group of the first pattern that fits one of the files. */
export function search(repo: Repo, files: string[], ...patterns: RegExp[]): string | null {
  for (const file of files) {
    const text = repo.text(file)
    for (const pattern of patterns) {
      const found = text && pattern.exec(text)
      if (found) return found[1]!
    }
  }
  return null
}
export const port = (text: string | null | undefined): number | null => {
  const value = Number(text)
  return Number.isInteger(value) && value > 0 && value < 65_536 ? value : null
}
