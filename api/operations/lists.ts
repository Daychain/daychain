// The parts of docs/api.md that are made from the catalogue, so that they cannot say something else.
// After a change here:   cd api && RENEW=1 bun test test/documents.test.ts
// What every other folder still has to change, as tables:   cd api && bun -e 'console.log((await import("./operations/lists")).changesElsewhere())'

import { all, isBuilt, waitsFor } from "./index"
import { alsoNeeded, needs, type NeedId } from "./needs"

const cell = (text: string): string => text.replaceAll("|", "\\|")
const FOLDERS = ["server", "cli", "shell", "app", "linux", "vault", "extend", "live", "engine", "factory", "root", "docs"] as const

export function counts(): string {
  const now = all.filter(([, it]) => isBuilt(it)), here = now.filter(([, it]) => it.at !== "service").length
  return `${all.length} operations. ${now.length} need nothing but the work in \`api/\` and \`integrations/\`: ${now.length - here} are answered by the service, ${here} happen on the computer in front of you. ${all.length - now.length} wait for a change in another folder.`
}

export function areas(): string {
  const nouns = new Map<string, { now: string[]; later: string[]; needs: Set<NeedId> }>()
  for (const [name, it] of all) {
    const [noun, verb] = name.split(".") as [string, string], row = nouns.get(noun) ?? { now: [], later: [], needs: new Set() }
    ;(isBuilt(it) ? row.now : row.later).push(verb)
    for (const id of waitsFor(it)) row.needs.add(id)
    nouns.set(noun, row)
  }
  return ["| Noun | Can be built now | Waits | For |", "|---|---|---|---|", ...[...nouns].map(([noun, row]) => `| \`${noun}\` | ${row.now.join(", ")} | ${row.later.join(", ")} | ${[...row.needs].map(id => `\`${id}\``).join(", ")} |`)].join("\n")
}

export function changesElsewhere(): string {
  return FOLDERS.flatMap(folder => {
    const byStep = (a: { step?: number }, b: { step?: number }): number => (a.step ?? 0) - (b.step ?? 0), own = alsoNeeded.filter(it => it.in === folder).sort(byStep)
    const open = (Object.keys(needs) as NeedId[]).filter(id => needs[id].in === folder && !needs[id].done).sort((a, b) => byStep(needs[a], needs[b]))
    if (!own.length && !open.length) return []
    const waiting = (id: NeedId): string => { const names = all.filter(([, it]) => it.needs.includes(id)).map(([name]) => `\`${name}\``); return names.length > 6 ? `${names.slice(0, 5).join(", ")} and ${names.length - 5} more` : names.join(", ") }
    return [
      `### ${folder === "root" ? "The root of the repository" : `${folder}/`}`, "",
      ...(own.length ? ["| Step | Where | What | Proof |", "|---|---|---|---|", ...own.map(it => `| ${it.step} | ${cell(it.file)} | ${cell(it.what)} | ${cell(it.proof)} |`)] : []), ...(own.length && open.length ? [""] : []),
      ...(open.length ? ["| Step | Need | Where | What has to be there | What waits for it |", "|---|---|---|---|---|", ...open.map(id => `| ${needs[id].step} | \`${id}\` | ${cell(needs[id].file ?? "")} | ${cell(needs[id].what)} | ${waiting(id)} |`)] : []), "",
    ]
  }).join("\n").trimEnd()
}

export const made: Record<string, { file: string; text: () => string }> = {
  counts: { file: "docs/api.md", text: counts },
  areas: { file: "docs/api.md", text: areas },
}
