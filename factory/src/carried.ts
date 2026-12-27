// Runs while the program is built (it is imported as a macro), so that a compiled
// Daychain has these folders inside it and needs no files next to it.

import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

/** The text files of a folder of this repository, by path. */
export function folder(name: string): Record<string, string> {
  const root = join(import.meta.dir, "../..", name)
  const paths = (readdirSync(root, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile() && entry.name !== ".DS_Store").map(entry => join(entry.parentPath, entry.name).slice(root.length + 1))
  return Object.fromEntries(paths.sort().map(path => [path, readFileSync(join(root, path), "utf8")]))
}
