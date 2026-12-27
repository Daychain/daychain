// What the npm registry says about a package. It needs no key.
// https://github.com/npm/registry/blob/main/docs/REGISTRY-API.md

import type { OwnTool } from "."

const name = { type: "string", description: "The exact name, for example react or @types/node.", minLength: 1, maxLength: 214 }
const path = (text: string): string => encodeURIComponent(text).replace(/^%40/, "@")
const list = (of: unknown): string => { const names = Object.entries((of ?? {}) as Record<string, string>); return names.length ? names.slice(0, 60).map(([key, range]) => `${key} ${range}`).join(", ") : "none" }

export const npm: readonly OwnTool[] = [
  {
    name: "get_package", description: "One version of an npm package: licence, what it needs, how large it is, where its source is, and whether it runs something when it is installed or is no longer cared for.",
    inputSchema: { type: "object", properties: { name, version: { type: "string", description: "Left out: the latest.", minLength: 1, maxLength: 100 } }, required: ["name"], additionalProperties: false },
    async run(args, fetch) {
      const found = await fetch(`/${path(args.name)}/${path(args.version ?? "latest")}`)
      if (!found) return `There is no ${args.name}${args.version ? ` ${args.version}` : ""} at npm.`
      const at = ["preinstall", "install", "postinstall"].filter(step => found.scripts?.[step])
      return [
        `${found.name} ${found.version}: ${found.description ?? ""}`, ...(found.deprecated ? [`No longer cared for: ${found.deprecated}`] : []),
        `Licence: ${typeof found.license === "string" ? found.license : found.license?.type ?? "not said"}`, `Needs: ${list(found.dependencies)}`, `Needs beside it: ${list(found.peerDependencies)}`,
        `Runs when it is installed: ${at.length ? at.join(", ") : "nothing"}`, `Size: ${found.dist?.unpackedSize ? `${Math.round(found.dist.unpackedSize / 1024)} KB in ${found.dist.fileCount ?? "?"} files` : "not said"}`,
        `Source: ${typeof found.repository === "string" ? found.repository : found.repository?.url ?? "not said"}`, `Node: ${found.engines?.node ?? "not said"}`,
      ].join("\n")
    },
  },
  {
    name: "list_versions", description: "The marked versions of an npm package, such as latest and next, and its last 40 versions.",
    inputSchema: { type: "object", properties: { name }, required: ["name"], additionalProperties: false },
    async run(args, fetch) {
      const found = await fetch(`/${path(args.name)}`, undefined, "application/vnd.npm.install-v1+json")
      if (!found) return `There is no ${args.name} at npm.`
      const versions = Object.keys(found.versions ?? {})
      return [`Marked: ${list(found["dist-tags"])}`, `Last changed: ${found.modified ?? "not said"}`, `The last of ${versions.length}: ${versions.slice(-40).reverse().join(", ")}`].join("\n")
    },
  },
  {
    name: "search_packages", description: "Finds npm packages by words. The order is npm's. Look at a package with get_package before you use it.",
    inputSchema: { type: "object", properties: { words: { type: "string", minLength: 2, maxLength: 200 } }, required: ["words"], additionalProperties: false },
    async run(args, fetch) {
      const found: any[] = (await fetch(`/-/v1/search?size=15&text=${encodeURIComponent(args.words)}`))?.objects ?? []
      return found.length ? found.map(({ package: one, downloads }) => `${one.name} ${one.version} (${one.date?.slice(0, 10) ?? "?"}${downloads?.weekly ? `, ${downloads.weekly} downloads a week` : ""}): ${one.description ?? ""}`).join("\n") : "Nothing was found."
    },
  },
]
