// Makes collections.json anew: which skills the known collections have now, at which
// commit, with which licence. Only names are kept. For whoever makes a release:
//   bun extend/plugins/tools/gather.ts [owner/repository@commit ...]
// Without addresses it takes those in the file, each at its newest commit.

import { join } from "node:path"
import type { Offer } from "../../contract"
import type { Fetched } from "../fetch"
import { fetchCommit, newestCommit } from "../fetch"
import { LICENCE_FILE } from "../licence"
import { look } from "../look"
import { readWritten } from "../skill"

const FILE = join(import.meta.dir, "../collections.json"), NOWHERE = { tree: "/nowhere", home: "/nowhere" }
type Collection = { title: string; by: string; address: string; path: string; ref: string; licence: string; skills: string[] }

/** One fetch for a whole repository, however many plugins it has. */
export async function wholeOf(repository: string, ref: string | null): Promise<{ commit: string; means: NonNullable<NonNullable<Parameters<typeof look>[2]>["means"]> }> {
  const all = await fetchCommit({ url: `https://github.com/${repository}.git`, ref, path: "" })
  const part = (path: string): Fetched => ({ commit: all.commit, belongs: all.belongs, files: new Map([...all.files].flatMap(([name, bytes]) => (name.startsWith(`${path}/`) ? [[name.slice(path.length + 1), bytes]] : []))), skipped: all.skipped.flatMap(item => (item.path.startsWith(`${path}/`) ? [{ ...item, path: item.path.slice(path.length + 1) }] : [])), above: new Map([...all.files].filter(([name]) => LICENCE_FILE.test(name.split("/").at(-1)!) && `${path}/`.startsWith(name.slice(0, name.lastIndexOf("/") + 1)))) })
  return { commit: all.commit!, means: { fetch: async ({ path }) => (path ? part(path) : all), newest: async () => all.commit!, follows: async () => null, json: async () => ({}) } }
}

if (import.meta.main) {
  const old = (await Bun.file(FILE).json().catch(() => ({ collections: [] }))) as { collections: Collection[] }, given = process.argv.slice(2), collections: Collection[] = []
  const wanted = given.length ? given.map(item => item.split("@") as [string, string?]) : [...new Set(old.collections.map(item => item.address.slice("github.com:".length)))].map(item => [item] as [string, string?])
  for (const [repository, ref] of wanted) {
    const { commit, means } = await wholeOf(repository, ref ?? await newestCommit({ url: `https://github.com/${repository}.git`, ref: null }))
    const keep = (offer: Offer): void => {
      const byLicence = new Map<string, string[]>()
      for (const part of offer.parts) {
        const licence = part.kind === "skill" && !part.changed.some(line => line.startsWith("It was a command")) ? readWritten(part.files[0]!.text)?.from.licence : null
        if (licence) byLicence.set(licence, [...(byLicence.get(licence) ?? []), part.name])
      }
      for (const [licence, skills] of byLicence) collections.push({ title: offer.title, by: offer.by, address: offer.source.source, path: offer.source.path, ref: commit, licence, skills: skills.sort() })
    }
    const top = await look({ address: repository, ref: commit }, NOWHERE, { means })
    if (!top.ok) throw new Error(`${repository}: ${top.problems[0]!.what}`)
    keep(top.value)
    for (const { source } of top.value.holds) if (source.address === `github.com:${repository}`) { const one = await look(source, NOWHERE, { means }); if (one.ok) keep(one.value) }
    console.log(`${repository} ${commit.slice(0, 12)}: ${collections.filter(item => item.address.endsWith(repository)).reduce((sum, item) => sum + item.skills.length, 0)} skills`)
  }
  await Bun.write(FILE, `${JSON.stringify({ looked: new Date().toISOString().slice(0, 10), collections }, null, 1)}\n`)
}
