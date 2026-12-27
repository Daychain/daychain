// Requests that people save to use them again, with blanks for what is different each
// time. They are files of the factory, so a team has the same ones. The spec has no
// place for them, and a factory with them stays valid: other programs skip the folder.

import type { SavedRequest } from "./contract"
import { digest } from "./files"
import type { Shelf } from "./shelf"

export const FILE = /^requests\/([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/, BLANK = /\{\{\s*([a-z][a-z0-9_-]{0,39})\s*\}\}/gi
export const LONGEST = 20_000

/** All that can be read. What is wrong with one is said and stops nothing, because no work depends on it. */
export function requestsIn(tree: Shelf): SavedRequest[] {
  const found: SavedRequest[] = []
  for (const path of [...tree.files.keys()].filter(path => path.startsWith("requests/")).sort()) {
    const id = FILE.exec(path)?.[1], wrong = (what: string, fix: string): void => tree.problem("warning", path, null, what, fix)
    if (!id) { wrong("this is no saved request", "Name the file with small letters, digits and single dashes, for example requests/weekly-report.md."); continue }
    const doc = tree.request(path), title = doc?.value["title"], text = doc?.body.trim()
    if (!doc) continue
    if (typeof title !== "string" || !title.trim() || title.includes("\n")) wrong("this saved request has no title", "Write one line in its header, for example title: Weekly report.")
    else if (!text) wrong("this saved request has no words", "Write them below the header.")
    else if (text.length > LONGEST) wrong(`this saved request has ${text.length} letters`, `It may have ${LONGEST}. Make it shorter.`)
    else found.push({ id, title: title.trim(), text, blanks: blanksIn(text), version: digest(`${title.trim()}\n${text}`).slice(7, 19) })
  }
  return found.sort((a, b) => a.title.localeCompare(b.title, "en"))
}
const blanksIn = (text: string): string[] => [...new Set([...text.matchAll(BLANK)].map(found => found[1]!))]
