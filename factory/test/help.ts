// Trees for the tests, written as text.

import { box, boxFiles, version } from "../src/box"
import type { Lock, LockedSource, Policy } from "../src/contract"
import { type Files, folderDigest } from "../src/files"
import { type Machine, resolveFiles, type Site } from "../src/resolve"

export type Texts = Record<string, string>
export const filesOf = (texts: Texts): Files => new Map(Object.entries(texts).map(([path, text]) => [path, new TextEncoder().encode(text)]))

export const FACTORY = `schemaVersion: "0.2.0"
name: Todo
repositories:
  - { owner: acme, name: todo }
extends: daychain/standard
blueprint: { extends: daychain/way }
workerDefaults:
  model: here/qwen3-coder
  runner: daychain/node
networkPolicy: { allowedHosts: [registry.npmjs.org] }
x-daychain:
  judges: same-model
  providers:
    here: { speaks: openai, url: "http://localhost:11434/v1", local: true }
`
export const IMPORT = `source: daychain/daychain@v${version}
path: packs/daychain
bundles: [standard]
`
/** Without a second model everything has one; with it, judges have another. */
export const judged = (model: string): Texts => Object.fromEntries(["reviewer", "signer"].map(name => [`workers/@daychain/${name}/worker.md`, `---\nextends: daychain/${name}\nmodel: ${model}\n---\n`]))

export const lockOf = (sources: LockedSource[] = []): string => JSON.stringify({ version: 1, daychain: version, sources: [{ ...box, alias: "daychain" }, ...sources], ejected: [] } satisfies Lock)
/** The smallest factory of docs/framework.md, with changes. A null takes a file away. */
export function smallest(changes: Record<string, string | null> = {}, sources: LockedSource[] = []): Texts {
  const all: Record<string, string | null> = { "factory.yaml": FACTORY, "imports/daychain.yaml": IMPORT, "daychain.lock.json": lockOf(sources), ...changes }
  return Object.fromEntries(Object.entries(all).filter((item): item is [string, string] => item[1] !== null))
}
export const more = (text: string, lines: string): string => `${text}${lines}\n`

/** A shared source and its place in the lock file. */
export function shared(alias: string | null, texts: Texts, source = "github.com:acme/shared", path = "", ref: string | null = "v1"): { files: Files; entry: LockedSource } {
  const files = filesOf(texts)
  return { files, entry: { alias, source, path, ref, commit: "a".repeat(40), digest: folderDigest(files) } }
}

export const machineOf = (o: Partial<Omit<Machine, "copy">> & { sources?: { files: Files; entry: LockedSource }[] } = {}): Machine => ({
  policy: null, models: { version: 1, providers: {}, names: {} }, places: { version: 1, repositories: {} }, choices: [], ...o,
  copy: entry => (entry.digest === box.digest ? boxFiles : o.sources?.find(item => item.entry.digest === entry.digest)?.files ?? null),
})
export const INSIDE: Site = { kind: "inside", root: "/projects/todo", address: "github.com:acme/todo" }
export const SEPARATE: Site = { kind: "separate", root: "/projects/factory", address: "github.com:acme/factory" }

export const draft = (texts: Texts, machine: Machine = machineOf(), site: Site = INSIDE) => resolveFiles(filesOf(texts), site, machine)
/** Problems as short lines, for a comparison that a person can read. */
export const said = (result: { problems: { level: string; file: string | null; line: number | null; what: string }[] }, ...levels: string[]): string[] =>
  result.problems.filter(item => !levels.length || levels.includes(item.level)).map(item => `${item.level} ${item.file ?? "-"}:${item.line ?? "-"} ${item.what}`)
export type { Policy }
