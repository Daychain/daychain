// The licences of everything that others made and a program of Daychain carries. compile.ts builds nothing while one is missing, and the program takes
// this text in while it is built (cli/src/licences.ts, as a macro), so `daychain licences` shows it wherever the program goes. What counts is what
// each part names as needed to run, and everything that those need: nobody types a list of packages.

import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"

const REPOSITORY = join(import.meta.dir, "..")
/** The parts with packages of others that end up in the program, and what brings their packages. */
const PARTS = [["engine", "bun install --frozen-lockfile"], ["extend", "bun install --frozen-lockfile"], ["app", "npm ci"]] as const
const LICENCE = /^(licen[cs]e|copying|notice|third.?party)/i

export type Package = { name: string; version: string; licence: string; texts: string[] }
type Manifest = { name: string; version: string; license?: unknown; dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> }

const manifest = (folder: string): Manifest => JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as Manifest

/** Where a package lies for the one that asks for it: in its own node_modules, or in one further up, as far as the part. */
function find(name: string, from: string, part: string): string | null {
  for (let at = from; at.startsWith(part); at = dirname(at)) {
    const folder = join(at, "node_modules", name)
    if (existsSync(join(folder, "package.json"))) return folder
  }
  return null
}

/** Throws with what to do when a package is not there, or says nothing of its licence. */
export function packages(root = REPOSITORY): Package[] {
  const found = new Map<string, Package>(), seen = new Set<string>()
  for (const [name, get] of PARTS) {
    const part = join(root, name)
    // What an optional package is for is left out on purpose when it is not there.
    const wanted = (of: Manifest, from: string) => [...Object.keys(of.dependencies ?? {}).map(dependency => ({ dependency, from, must: true })), ...Object.keys(of.optionalDependencies ?? {}).map(dependency => ({ dependency, from, must: false }))]
    const open = wanted(manifest(part), part)
    for (const { dependency, from, must } of open) {
      const folder = find(dependency, from, part)
      if (!folder) {
        if (must) throw new Error(`The program is not built without ${dependency}, which ${name}/ needs. Get it: cd ${name} && ${get}`)
        continue
      }
      if (seen.has(folder)) continue
      seen.add(folder)
      const about = manifest(folder), texts = readdirSync(folder).filter(file => LICENCE.test(file)).sort().map(file => readFileSync(join(folder, file), "utf8").trim())
      if (typeof about.license !== "string" || !texts.length) throw new Error(`The program is not built: ${about.name} ${about.version}, which ${name}/ needs, comes without its licence.`)
      found.set(`${about.name}@${about.version}`, { name: about.name, version: about.version, licence: about.license, texts })
      open.push(...wanted(about, folder))
    }
  }
  return [...found.values()].sort((a, b) => (a.name === b.name ? (a.version < b.version ? -1 : 1) : a.name < b.name ? -1 : 1))
}

/** Daychain's own notice, then each package with its licence, then the licence of Daychain. */
export function licences(root = REPOSITORY): string {
  const all = packages(root), own = (file: string): string => readFileSync(join(root, file), "utf8").trim(), line = "-".repeat(72)
  return [
    own("NOTICE"),
    `${line}\n\nThe program also carries ${all.length} packages that others made. Each is named here with its licence.`,
    ...all.map(({ name, version, licence, texts }) => `${line}\n${name} ${version} (${licence})\n\n${texts.join("\n\n")}`),
    `${line}\nDaychain itself\n\n${own("LICENSE")}`,
  ].join("\n\n") + "\n"
}
