// Puts settings together: Daychain's own values, then the shared ones in the order
// of `extends`, then factory.yaml. Every value keeps where it came from.

import { boxFiles, box } from "./box"
import type { Enforced, Origin, Paths } from "./contract"
import { Ledger } from "./ledger"
import type { Library } from "./library"
import { type Doc, type Fields, Shelf } from "./shelf"

/** One file with settings. */
export type Block = { shelf: Shelf; doc: Doc }

/** The box as the program's own layer, for a factory that does not import it. */
export const program = new Shelf(boxFiles, { layer: "daychain", alias: null, from: "daychain", digest: box.digest }, problem => { throw new Error(`The factory in the box is broken: ${problem.file}: ${problem.what}. ${problem.fix}`) })
const standard: Block = { shelf: program, doc: program.doc("settings", "standard")! }

/** Shared settings with everything they build on, the lowest first. */
export function blocksOf(library: Library, refs: unknown, by: Block, above: Doc[] = [], count = { blocks: 0 }): Block[] {
  return [refs ?? []].flat().flatMap((ref, index) => {
    const line = by.doc.line("extends", index), found = library.find("settings", ref, { shelf: by.shelf, file: by.doc.file, line })
    if (!found) return []
    if (above.includes(found.doc)) { by.shelf.problem("error", by.doc.file, line, "extends goes round in a circle", "One of these settings has to stand by itself.", "4.1"); return [] }
    if (++count.blocks > MOST) { if (count.blocks === MOST + 1) by.shelf.problem("error", by.doc.file, line, `more than ${MOST} settings that build on each other`, "Put some of them together.", "4.1"); return [] }
    return [...blocksOf(library, found.doc.value["extends"], found, [...above, found.doc], count), found]
  })
}

/** Far more than a person can follow. Without an end, a few small files that name each other twice could fill the memory. */
export const MOST = 200

const WHOLE = ["description", "secrets", "mcpServers", "hooks", "networkPolicy", "cloudProviders", "integrations", "scorerDefaults"]
const LISTS = ["sensitive", "locked", "promises", "shared", "untested"] as const
export type AllPaths = Record<(typeof LISTS)[number], string[]>

/** The settings of these blocks, a later one over an earlier one. */
export function lay(blocks: readonly Block[]): { ledger: Ledger; defaults: Block | null } {
  const ledger = new Ledger()
  let defaults: Block | null = null
  for (const block of [standard, ...blocks]) {
    const { shelf, doc } = block, { value } = doc, extra: Fields = value["x-daychain"] ?? {}
    // What the program itself says stands in no file of the factory.
    const at = (...path: (string | number)[]): Origin => (shelf === program ? shelf.origin(null) : shelf.origin(doc.file, doc.line(...path)))
    for (const key of WHOLE) if (value[key] !== undefined && value[key] !== null && !(shelf === program && key === "description")) ledger.set(key, value[key], at(key))
    for (const key of ["workerDefaults", "agentDefaults"]) if (value[key]) {
      if (key === "agentDefaults") shelf.problem("warning", doc.file, doc.line(key), "agentDefaults", "This is the old name. Write workerDefaults.", "4")
      ledger.set("workerDefaults", value[key], at(key))
      defaults = block
    }
    for (const key of ["branch", "judges", "manner", "language", "brand", "panels"]) if (extra[key] !== undefined) ledger.set(key, extra[key], at("x-daychain", key))
    for (const group of ["budgets", "limits", "routing", "autonomy", "talk", "skills", "providers", "models"]) for (const [key, item] of Object.entries(extra[group] ?? {})) ledger.set(`${group}.${key}`, item, at("x-daychain", group, key))
    if (extra["paths"]) joinPaths(ledger, extra["paths"], list => at("x-daychain", "paths", list), stray => shelf.problem("warning", doc.file, doc.line("x-daychain", "paths", "off"), `off: ${JSON.stringify(stray)}`, "No earlier layer has this path, so there is nothing to take out."))
  }
  return { ledger, defaults }
}

/** Adds the paths of one layer. `off` first takes entries of earlier layers out of whichever list they are in. */
export function joinPaths(ledger: Ledger, paths: Paths, at: (list: string) => Origin, stray: (path: string) => void): void {
  const now = pathsOf(ledger), off = new Set(paths.off ?? [])
  for (const path of off) if (!LISTS.some(list => now[list].includes(path))) stray(path)
  for (const list of LISTS) {
    const less = now[list].some(path => off.has(path))
    if (paths[list] || less) ledger.set(`paths.${list}`, [...new Set([...now[list].filter(path => !off.has(path)), ...(paths[list] ?? [])])], at(paths[list] ? list : "off"))
  }
}
export const pathsOf = (ledger: Ledger): AllPaths => Object.fromEntries(LISTS.map(list => [list, ledger.value<string[]>(`paths.${list}`) ?? []])) as AllPaths

/** What a block says under `enforced`. */
export const enforcedBy = ({ doc }: Block): Enforced | null => doc.value["x-daychain"]?.enforced ?? null
