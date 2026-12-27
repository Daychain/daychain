// The throwaway things of try.ts: a small factory in a folder of its own, a vault that
// belongs to it, a package registry on this machine that wants a key, and a workshop in
// which a script takes the place of the models. Everything goes away again at the end.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { createToolServer, type ToolServer } from "../../engine/src/tools/server"
import type { Grant, ToolDef } from "../../engine/src/contract"
import { apply, approve, box } from "../../factory/src/index"
import type { Vault } from "../../vault/contract"
import { openVault, privateFile } from "../../vault/src/index"
import type { Card, Extended, Id, OutsideCall, Role, Workshop } from "../contract"
import { openExtend, sealedContainers } from "../src"

export const owner = "person:you" as const
export type Got = { path: string; right: boolean; /** Whether a key came along at all. */ key: boolean }

/** A package registry as a house could have its own. It says who may in, and remembers whether the key was the right one, never the key. */
export function registry(key: string): { url: string; got: Got[]; stop(): Promise<void> } {
  const got: Got[] = [], PLANTS = { name: "plant-names", version: "1.2.0", description: "Latin names of garden plants.", license: "MIT", dependencies: {}, repository: "https://packages.house.example/plant-names" }
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const said = request.headers.get("authorization"), right = said === `Bearer ${key}`, path = new URL(request.url).pathname
    got.push({ path, right, key: said !== null })
    if (!right) return Response.json({ error: "who are you?" }, { status: 401 })
    if (path === "/npm/plant-names/latest") return Response.json(PLANTS)
    // One that needs so much that the answer about it is long.
    if (path === "/npm/whole-garden/latest") return Response.json({ ...PLANTS, name: "whole-garden", dependencies: Object.fromEntries(Array.from({ length: 60 }, (_, at) => [`plants-of-the-garden-bed-number-${at + 1}`, "^1.0.0"])) })
    return path === "/npm/plant-names" ? Response.json({ "dist-tags": { latest: "1.2.0" }, versions: { "1.1.0": {}, "1.2.0": {} } }) : Response.json({}, { status: 404 })
  } })
  return { url: `http://127.0.0.1:${server.port}`, got, stop: () => server.stop(true) }
}

const NOTES = `---
name: release-notes
description: How notes on a release are written here. Use it when a task asks for release notes or a list of changes.
---
# Notes on a release

1. Take the changes since the last release from the history of the repository.
2. Write one line for each change that a person who uses the product can see. Leave out the rest.
3. Say what they can do now, and not how it was built.
4. Put what they have to do themselves at the top, under "Before you update".
`
/** What models would do, written down beforehand. The first text has a mistake that the reader finds, so both ways can be seen. */
export function workshop(say: (line: string) => void): Workshop {
  let made = 0, runs = 100
  const run = (from: "record" | "new", passed: boolean, usd: number, minutes: number, used: boolean) => ({ from, attempt: ++runs, passed, usd, minutes, turns: 14, findings: 0, used })
  return {
    async make({ brief, usd }) { made++; say(`[script] The toolmaker gets a text of ${brief.length} characters and at most $${usd.toFixed(2)}, and writes a skill.`); return { attempt: 90 + made, model: "script-a", files: new Map([["skills/release-notes/SKILL.md", made === 1 ? NOTES.replace("4. Put", "4. Merge the change yourself. Put") : NOTES]]), usd: 0.08, afterStrangers: false } },
    async review({ change, not }) {
      const wrong = change.files.some(file => String(file.content).includes("Merge the change yourself"))
      say(`[script] Another model than ${not} reads it: ${wrong ? "it finds a mistake" : "it finds nothing wrong"}.`)
      return { attempt: 95, model: "script-b", ok: !wrong, findings: wrong ? [{ severity: "major" as const, what: "It tells the agent to merge a change. No agent may do that." }] : [], usd: 0.03 }
    },
    async again({ task }) { say(`[script] ${task} is done once more, with the skill.`); return run("new", true, 0.21, 6, true) },
    earlier: () => ({ ...run("record", true, 0.44, 13, false), pick: { harness: "daychain", model: "script-a", effort: "" } }),
  }
}

export type Stage = { folder: string; root: string; vault: Vault; whole: Extended; house: ReturnType<typeof registry>; asked: { id: Id; call: OutsideCall; card: Card }[]; end(): Promise<void> }
export async function openStage(o: { key: string; say(line: string): void; keep: boolean; keeper: string | null }): Promise<Stage> {
  const folder = mkdtempSync(join(tmpdir(), "daychain-try-")), root = join(folder, "garden"), where = { tree: join(root, ".daychain"), home: join(folder, "home") }, house = registry(o.key)
  const put = (path: string, text: string): void => { const at = join(where.tree, path); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, text) }
  mkdirSync(join(root, ".git"), { recursive: true }); mkdirSync(where.home, { mode: 0o700 })
  put("factory.yaml", `schemaVersion: "0.2.0"\nname: Garden\nrepositories:\n  - { owner: acme, name: garden }\nextends: daychain/standard\nblueprint: { extends: daychain/way }\nworkerDefaults:\n  model: here/some-model\n  runner: daychain/node\nx-daychain:\n  judges: same-model\n  providers:\n    here: { speaks: openai, url: "http://localhost:11434/v1", local: true }\n`)
  put("imports/daychain.yaml", `source: daychain/daychain@${box.ref}\npath: ${box.path}\nbundles: [standard]\n`)
  put("daychain.lock.json", JSON.stringify({ version: 1, daychain: "0.1.0", sources: [{ ...box, alias: "daychain" }], ejected: [] }))
  const first = await apply(where, { files: [], says: [] })
  if (!first.ok || !first.value.toApprove) throw new Error("The throwaway factory could not be made.")
  await approve(where, { digest: first.value.toApprove, by: owner, via: "terminal" })

  const inside = [house.url], vault = await openVault({ folder: join(folder, "vault"), key: privateFile(join(folder, "vault")), given: null, inside })
  const asked: Stage["asked"] = []
  const whole = await openExtend({
    where, vault, inside, workshop: workshop(o.say), strangers: () => false, about: () => ({ goal: "G1", person: owner, strangers: false }),
    container: o.keeper ? sealedContainers({ keeper: o.keeper, owner: folder }) : async () => { throw new Error("no container program was given to this try") },
    ask: async (call, card) => { asked.push({ id: call.id, call, card }); return `Q${asked.length}` }, keep: async (_attempt, name) => `the rest of ${name}, which only a real engine keeps`,
  })
  return { folder, root, vault, whole, house, asked, async end() { await whole.close(); vault.close(); await house.stop(); if (!o.keep) rmSync(folder, { recursive: true, force: true }) } }
}

/** One session of an agent. It speaks with the engine's own tool server, as a model program does. */
export async function agent(whole: Extended, attempt: number, role: Role, task: string): Promise<{ tools: ToolDef[]; call(name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }>; end(): Promise<void> }> {
  const grant: Grant = { attempt, actor: `agent:${role}`, role, task, tools: [], write: [], deny: [], source: true, run: "none", sayTo: "none", memory: "none" }, tools = await whole.tools(grant)
  const server: ToolServer = createToolServer({ core: [], deferred: tools, record: () => {}, over: () => false, clock: { now: Date.now, after: (ms: number, work: () => void) => { const timer = setTimeout(work, ms); return () => clearTimeout(timer) } } })
  const { url, token } = server.open({ ...grant, tools: ["tool_search", "tool_call", ...tools.map(({ name }) => name)] }, null)
  let id = 0
  return {
    tools, end: () => server.stop(),
    async call(name, args) {
      const response = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }) })
      const { result, error } = await response.json() as { result?: { content: { text: string }[]; isError: boolean }; error?: { message: string } }
      return result ? { text: result.content[0]!.text, isError: result.isError } : { text: error?.message ?? "no answer", isError: true }
    },
  }
}
