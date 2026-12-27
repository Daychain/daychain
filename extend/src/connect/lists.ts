// Lists that can be searched for connectors: Daychain's own, and the public
// registry of MCP. A hit in the registry is the word of a stranger. It is an
// address to look at and nothing more.
// https://modelcontextprotocol.io/registry/registry-aggregators

import { oneLine } from "../../../engine/src/text"
import type { Entry, Listed, PublicList } from "../../contract"
import { catalogue } from "../catalogue"
import { visible } from "./pin"
import { atMost, plainSend, type Send } from "./send"

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** Best first. A name counts most, then the words to find it by, then the sentences. */
export function searchCatalogue(words: string, entries: readonly Entry[] = catalogue): Entry[] {
  const wanted = wordsOf(words)
  if (!wanted.length) return [...entries]
  const score = (entry: Entry): number => {
    const names = wordsOf(`${entry.name} ${entry.title}`), by = entry.words.flatMap(wordsOf), says = wordsOf(`${entry.use} ${entry.reads} ${entry.changes}`)
    const scores = wanted.map(word => (names.includes(word) ? 20 : by.includes(word) ? 10 : names.some(name => name.startsWith(word)) ? 8 : by.some(name => name.startsWith(word)) ? 5 : says.some(name => name.startsWith(word)) ? 1 : 0))
    return scores.reduce<number>((sum, one) => sum + one, 0) - scores.filter(one => one === 0).length
  }
  return entries.map(entry => ({ entry, score: score(entry) })).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name)).map(({ entry }) => entry)
}

export const own: PublicList = {
  id: "daychain", title: "Daychain's own list", holds: "connectors", says: "Each entry was tried, or described from the pages of its service, by the people who make Daychain.", local: true,
  search: async (words, limit) => searchCatalogue(words).slice(0, limit).map(entry => ({
    list: "daychain", name: entry.name, title: entry.title, says: entry.use, source: entry.name, others: 0,
    known: [entry.tried ? `tried on ${entry.tried.at}` : "described from the pages of the service, not tried yet", entry.signIn.kind === "none" ? "needs no key" : entry.signIn.kind === "key" ? "needs a key" : "you sign in"],
  })),
}

const REGISTRY = "https://registry.modelcontextprotocol.io/v0.1/servers"
type Json = Record<string, any>

/** The words go to the registry, so it is off until somebody turns it on. */
export function registry(send: Send = plainSend(["registry.modelcontextprotocol.io"])): PublicList {
  return {
    id: "mcp-registry", title: "MCP registry", holds: "connectors", local: false,
    says: "Anybody can publish here. The registry checks who owns the name, and not what the program does.",
    async search(words, limit) {
      const url = new URL(REGISTRY)
      for (const [name, value] of Object.entries({ search: words.slice(0, 100), version: "latest", limit: String(Math.min(100, Math.max(1, limit) * 3)) })) url.searchParams.set(name, value)
      const response = await send(new Request(url.href, { headers: { accept: "application/json", "user-agent": "daychain" }, redirect: "manual", signal: AbortSignal.timeout(15_000) }))
      if (response.status !== 200) throw new Error("The MCP registry did not answer. Try again later.")
      const found = await atMost(response, 8 * 1024 * 1024, () => new Error("The MCP registry sent too much.")).json() as { servers?: Json[] }
      const all = (Array.isArray(found.servers) ? found.servers : []).flatMap(({ server, _meta }): (Listed & { sort: number })[] => {
        if (typeof server?.name !== "string" || _meta?.["io.modelcontextprotocol.registry/official"]?.status === "deleted") return []
        const name = oneLine(visible(server.name), 120), remote = (Array.isArray(server.remotes) ? server.remotes : []).find((one: Json) => typeof one?.url === "string" && one.type === "streamable-http" && one.url.startsWith("https://") && !one.url.includes("{"))
        const packages = (Array.isArray(server.packages) ? server.packages : []).map((one: Json) => oneLine(String(one?.registryType ?? ""), 20)), owner = name.split("/")[0]!.split(".").reverse().join(".")
        const known = [
          "nobody at Daychain has looked at it", owner.endsWith("github.io") || owner === "github.com" ? `published by the GitHub account ${name.split("/")[0]!.split(".").at(-1)}` : `published by whoever owns ${owner}`,
          remote ? `a server at ${new URL(remote.url).hostname}` : packages.includes("oci") ? "a program in an image" : `only a program to install (${[...new Set(packages)].join(", ") || "unknown"}), which Daychain does not run`,
          ...(_meta?.["io.modelcontextprotocol.registry/official"]?.status === "deprecated" ? ["its maker says that it should not be used any more"] : []),
        ]
        return [{ list: "mcp-registry", name, title: oneLine(visible(String(server.title ?? "")), 100) || name.split("/").at(-1)!, says: oneLine(visible(String(server.description ?? "")), 300), source: remote ? remote.url : name, known, others: 0, sort: (remote ? 0 : 1) }]
      })
      const same = new Map<string, number>()
      for (const { title } of all) same.set(title.toLowerCase(), (same.get(title.toLowerCase()) ?? 0) + 1)
      return all.sort((a, b) => a.sort - b.sort).slice(0, limit).map(({ sort: _, ...one }) => ({ ...one, others: same.get(one.title.toLowerCase())! - 1 }))
    },
  }
}
