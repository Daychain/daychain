// Where a tree is, and which repository that is.

import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs"
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path"
import type { Site } from "./resolve"

export const TREE = ".daychain"

/** The real path of a folder, also of one that is still to be made. */
export function realOf(path: string): string {
  const at = resolve(path)
  return existsSync(at) || dirname(at) === at ? realpathSync(at) : join(realOf(dirname(at)), basename(at))
}

/** The folders of a PATH in which a program of this machine can be, without those of the project: `npm run` puts some of them first. */
export function searchPath(path: string | undefined, project: string | null): string {
  const root = project === null ? null : realOf(project)
  return [...new Set((path ?? "").split(":"))].filter(folder => isAbsolute(folder) && (root === null || relative(root, realOf(folder)).startsWith(".."))).join(":")
}

export function siteOf(tree: string): Site {
  const here = realOf(tree)
  if (basename(resolve(tree)) === TREE) { const root = dirname(here); return { kind: "inside", root, address: addressAt(root) } }
  for (let folder = here; ; folder = dirname(folder)) {
    if (existsSync(join(folder, ".git"))) return { kind: "separate", root: folder, address: addressAt(folder) }
    if (dirname(folder) === folder) return { kind: "separate", root: here, address: null }
  }
}

/** The address of a repository in the spelling of the lock file, or null. Its settings are read as text, so none of them takes effect. */
export function addressAt(folder: string): string | null {
  const url = /^\[remote "origin"\]\s*\n(?:(?!\[).*\n)*?\s*url\s*=\s*(\S+)/m.exec(`${gitConfig(join(folder, ".git"))}\n`)?.[1]
  return url ? readAddress(url) : null
}
function gitConfig(git: string): string {
  try {
    const link = lstatSync(git).isFile() ? /^gitdir: (.+)$/m.exec(readFileSync(git, "utf8"))?.[1] : null, own = link ? resolve(dirname(git), link) : git
    // A second checkout keeps its settings with the first.
    const common = link && existsSync(join(own, "commondir")) ? resolve(own, readFileSync(join(own, "commondir"), "utf8").trim()) : own
    return readFileSync(join(common, "config"), "utf8")
  } catch { return "" }
}

/** "github.com:acme/todo" for each of the ways to write it. A name or a password in the address is left out. */
function readAddress(url: string): string | null {
  const found = /^(?:https?|ssh|git):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/.exec(url) ?? /^(?:[^@/:]+@)?([\w.-]+\.[\w-]+):(?!\/\/)(.+)$/.exec(url)
  if (!found) return null
  const host = found[1]!.toLowerCase(), parts = found[2]!.replace(/\/+$/, "").replace(/\.git$/, "").split("/").filter(Boolean)
  if (host === "ssh.dev.azure.com" && parts[0] === "v3") return `dev.azure.com:${parts.slice(1).join("/")}`
  if (host === "dev.azure.com") return `${host}:${parts.filter(part => part !== "_git").join("/")}`
  return parts.length > 1 ? `${host}:${parts.join("/")}` : null
}

/** What stands before a path of the tree in its repository: ".daychain/", or nothing for a tree that is a repository of its own. */
export function prefixOf(tree: string, site: Site): string {
  const inside = realOf(tree).slice(site.root.length + 1)
  return inside ? `${inside}/` : ""
}
