// Known weaknesses in open-source packages, from osv.dev. It needs no key.
// https://google.github.io/osv.dev/api/

import type { OwnTool } from "."

const ecosystem = { type: "string", description: "Where the package is from, for example npm, PyPI, Go, crates.io, Maven, RubyGems, NuGet or Packagist.", minLength: 2, maxLength: 40 }
const name = { type: "string", description: "The name of the package there.", minLength: 1, maxLength: 214 }, version = { type: "string", description: "The exact version, for example 4.17.20.", minLength: 1, maxLength: 100 }

const fixed = (found: any): string[] => [...new Set<string>((found.affected ?? []).flatMap((part: any) => (part.ranges ?? []).flatMap((range: any) => (range.events ?? []).flatMap((event: any) => (event.fixed && range.type !== "GIT" ? [event.fixed] : [])))))]
const line = (found: any): string => [
  `${found.id}${found.aliases?.length ? ` (${found.aliases.slice(0, 4).join(", ")})` : ""}: ${found.summary ?? String(found.details ?? "no summary").slice(0, 200)}`,
  `  how bad: ${found.database_specific?.severity ?? found.severity?.[0]?.score ?? "not said"}. Fixed in: ${fixed(found).slice(0, 8).join(", ") || "nothing yet"}.`,
].join("\n")

export const osv: readonly OwnTool[] = [
  {
    name: "check_package", description: "Known weaknesses of one version of an open-source package, with how bad they are and in which version they are fixed. Use it before a new package is added.",
    inputSchema: { type: "object", properties: { ecosystem, name, version }, required: ["ecosystem", "name", "version"], additionalProperties: false },
    async run(args, fetch) {
      const found: any[] = (await fetch("/v1/query", { package: { ecosystem: args.ecosystem, name: args.name }, version: args.version }))?.vulns ?? []
      if (!found.length) return `No known weakness in ${args.name} ${args.version} (${args.ecosystem}). A name that does not exist gives the same answer, so check the name.`
      return [`${found.length} known in ${args.name} ${args.version}:`, ...found.slice(0, 30).map(line)].join("\n")
    },
  },
  {
    name: "check_packages", description: "Looks at up to 100 packages at once and says which of them have known weaknesses. Only the numbers; ask for the details of one with get_weakness.",
    inputSchema: { type: "object", properties: { packages: { type: "array", minItems: 1, maxItems: 100, items: { type: "object", properties: { ecosystem, name, version }, required: ["ecosystem", "name", "version"], additionalProperties: false } } }, required: ["packages"], additionalProperties: false },
    async run(args, fetch) {
      const results: any[] = (await fetch("/v1/querybatch", { queries: args.packages.map((one: any) => ({ package: { ecosystem: one.ecosystem, name: one.name }, version: one.version })) }))?.results ?? []
      const hit = args.packages.flatMap((one: any, index: number) => (results[index]?.vulns?.length ? [`${one.name} ${one.version}: ${results[index].vulns.map((found: any) => found.id).join(", ")}`] : []))
      return hit.length ? `${hit.length} of ${args.packages.length} have known weaknesses:\n${hit.join("\n")}` : `None of the ${args.packages.length} has a known weakness.`
    },
  },
  {
    name: "get_weakness", description: "All that is known about one weakness, by its number, for example GHSA-35jh-r3h4-6jhm or CVE-2021-23337.",
    inputSchema: { type: "object", properties: { id: { type: "string", minLength: 3, maxLength: 60 } }, required: ["id"], additionalProperties: false },
    async run(args, fetch) {
      const found = await fetch(`/v1/vulns/${encodeURIComponent(args.id)}`)
      if (!found) return `There is nothing under ${args.id}.`
      const where = (found.affected ?? []).slice(0, 20).map((part: any) => `${part.package?.ecosystem ?? "?"} ${part.package?.name ?? "?"}`)
      return [line(found), where.length ? `In: ${[...new Set(where)].join(", ")}` : "", `Published: ${found.published ?? "not said"}`, "", String(found.details ?? ""), "", ...(found.references ?? []).slice(0, 10).map((ref: any) => ref.url)].join("\n")
    },
  },
]
