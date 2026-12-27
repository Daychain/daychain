// Runs while the program is built (it is imported as a macro), so that the program needs no files beside it.

import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

/** The files of a folder of this repository, by path, in base64 because pictures are among them. */
export function carry(name: string): Record<string, string> {
  const root = join(import.meta.dir, "../../..", name)
  const paths = readdirSync(root, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile() && entry.name !== ".DS_Store").map(entry => join(entry.parentPath, entry.name).slice(root.length + 1))
  return Object.fromEntries(paths.sort().map(path => [path, readFileSync(join(root, path)).toString("base64")]))
}
