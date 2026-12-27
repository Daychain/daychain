// Tries the entries of Daychain's list that need no key, against the real services.
// Run by hand, before an entry says "tried". The client package only runs in a
// sealed container, so this has two halves:
//
//   bun test/connect/live.ts door <socket> [host ...]    on the machine: the way out, to the hosts of these entries, to those named, and to no others
//   bun test/connect/live.ts try <socket>     in the container without a network, with that socket: asks each service

import { createServer, connect } from "node:net"
import { rmSync } from "node:fs"
import { serveOutgoing } from "../../../engine/src/computer/egress"
import type { ConnectorEntry } from "../../contract"
import { catalogue, openConnectors, tryConnector } from "../../src"
import { plainSend } from "../../src/connect/send"
import { entryFrom } from "../../src/connect/write"
import { pinOf, placeOf } from "../../src/connect/pin"
import { readEntry } from "../../src/connect/entry"
import { around, clean, context, door, grant } from "./help"

const free = catalogue.filter(entry => entry.signIn.kind === "none" && !entry.start.image), hosts = new Set(free.map(entry => new URL(entry.start.url!).hostname)), [how, socket = "", ...more] = process.argv.slice(2)
/** One harmless question for each. */
const ASK: Record<string, [string, Record<string, unknown>][]> = {
  osv: [["check_package", { ecosystem: "npm", name: "lodash", version: "4.17.20" }], ["get_weakness", { id: "GHSA-35jh-r3h4-6jhm" }], ["check_packages", { packages: [{ ecosystem: "PyPI", name: "jinja2", version: "2.4.1" }, { ecosystem: "npm", name: "zod", version: "4.0.0" }] }]],
  npm: [["get_package", { name: "zod" }], ["list_versions", { name: "@types/node" }], ["search_packages", { words: "markdown parser" }]],
  context7: [["resolve-library-id", { libraryName: "zod", query: "how to parse a string" }]], "microsoft-learn": [["microsoft_docs_search", { query: "azure functions timer trigger" }]], "aws-knowledge": [["aws___list_regions", {}], ["aws___search_documentation", { search_phrase: "s3 bucket versioning" }]],
  "cloudflare-docs": [["search_cloudflare_documentation", { query: "workers cron triggers" }]], huggingface: [["hub_repo_details", { repo_ids: ["openai/gpt-oss-20b"] }]], deepwiki: [["read_wiki_structure", { repoName: "oven-sh/bun" }]], exa: [["web_search_exa", { query: "model context protocol specification", objective: "The page of the specification itself.", numResults: 2 }]],
}

if (how === "door") {
  rmSync(socket, { force: true })
  for (const host of more) hosts.add(host)
  createServer({ allowHalfOpen: true }, client => { client.on("error", () => {}); void serveOutgoing(client, hosts) }).listen(socket, () => console.log(`open to ${[...hosts].join(", ")}`))
} else if (how === "try") {
  const bridge = createServer({ allowHalfOpen: true }, client => { const out = connect({ path: socket, allowHalfOpen: true }); client.on("error", () => out.destroy()); out.on("error", () => client.destroy()); client.pipe(out).pipe(client) })
  await new Promise<void>(done => bridge.listen(0, "127.0.0.1", done))
  const proxy = `http://127.0.0.1:${(bridge.address() as { port: number }).port}`
  // The name is looked up by the other half, which also checks the address.
  const send = plainSend(hosts, { find: async () => ["1.1.1.1"], fetch: (url, init) => { const headers = new Headers(init.headers as Headers), name = headers.get("host")!; headers.delete("host"); const to = new URL(url); to.hostname = name; const { tls: _, ...rest } = init; return fetch(to, { ...rest, headers, proxy }) } })
  for (const entry of free) {
    const from = entryFrom(entry)
    if (!from.ok) throw new Error(entry.name)
    // Only so that it goes through this door: no key is added.
    const draft: ConnectorEntry = { ...from.value, "x-daychain": { ...from.value["x-daychain"], key: { secret: "NONE", put: { header: "authorization", before: "Bearer " } } } }
    const through = door(send), tried = await tryConnector({ name: entry.name, entry: draft }, around([], through)), names = tried.tools.map(tool => tool.name)
    console.log(`\n${entry.name}: ${tried.says.join(" ")} [${tried.version}; ${tried.speaks}]`)
    const fresh = names.filter(name => !Object.hasOwn(entry.tools, name)), gone = Object.keys(entry.tools).filter(name => !names.includes(name)), unchecked = tried.tools.flatMap(tool => tool.unchecked.map(what => `${tool.name}: ${what}`))
    if (fresh.length) console.log(`  not in the entry: ${fresh.join(", ")}`)
    if (gone.length) console.log(`  not there any more: ${gone.join(", ")}`)
    if (unchecked.length) console.log(`  not checked here: ${unchecked.join("; ")}`)
    if (!tried.ok) continue
    const { connector } = readEntry(entry.name, draft), { clock: _, ...given } = around([{ ...connector!, pin: pinOf(entry.name, placeOf(connector!), tried.version, tried.tools) }], through), connectors = await openConnectors(given), mine = grant(1), tools = await connectors.tools(mine)
    console.log(`  an agent finds: ${tools.map(tool => tool.name).join(", ")} (${connectors.state()[0]!.says})`)
    for (const [name, args] of ASK[entry.name] ?? []) {
      const tool = tools.find(one => one.name === `${entry.name}.${name}`)
      if (!tool) { console.log(`  ${name}: not found`); continue }
      const before = connectors.calls({ limit: 1 })[0]?.id, answer = await tool.run(context(mine), args), [line] = connectors.calls({ limit: 1 })
      if (!line || line.id === before) { console.log(`  ${name}: not sent: ${answer.text}`); continue }
      console.log(`  ${name}: ${answer.ok ? "answered" : "did not work"}, ${line.bytes} bytes in ${line.ms} ms${answer.more ? ", the rest was kept" : ""}: ${answer.text.split("\n").slice(answer.ok ? 2 : 0, 6).join(" ").slice(0, 160)}`)
    }
    await connectors.close()
  }
  clean()
  bridge.close()
  process.exit(0)
} else console.log("door or try")
