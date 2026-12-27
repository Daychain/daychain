// Made-up plugins and a made-up factory on disk. No network, no model.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { Resolution, Where } from "../../../factory/src/contract"
import { apply, approve, box, resolve } from "../../../factory/src/index"
import type { Fetched } from "../../plugins/fetch"
import type { Means } from "../../plugins/look"
import type { Offer, Result } from "../../contract"

export type Texts = Record<string, string>
export const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
export const got = (texts: Texts, more: Partial<Fetched> = {}): Fetched => ({ files: new Map(Object.entries(texts).map(([path, text]) => [path, bytes(text)])), commit: "a".repeat(40), belongs: true, skipped: [], above: new Map(), ...more })
/** A source on the internet that is only a list of texts. */
export const means = (from: Fetched | ((git: Parameters<Means["fetch"]>[0]) => Fetched), record: unknown = {}): Means => ({ fetch: async git => (typeof from === "function" ? from(git) : from), newest: async () => (typeof from === "function" ? from({ url: "", ref: null, path: "" }) : from).commit!, follows: async () => true, json: async () => record })
export const value = <T>(result: Result<T>): T => { if (!result.ok) throw new Error(result.problems.map(item => `${item.file ?? ""} ${item.what}. ${item.fix}`).join("\n")); return result.value }
export const fault = (result: Result<unknown>): string => (result.ok ? "it went well" : result.problems.map(item => `${item.what}. ${item.fix}`).join("\n"))
export const partOf = <K extends Offer["parts"][number]["kind"]>(offer: Offer, kind: K, name: string): Extract<Offer["parts"][number], { kind: K }> => { const found = offer.parts.find(part => part.kind === kind && part.name === name); if (!found) throw new Error(`no ${kind} ${name}: ${offer.parts.map(part => `${part.kind}/${part.name}`).join(", ")}; left: ${offer.left.map(item => `${item.what}: ${item.why}`).join("; ")}`); return found as Extract<Offer["parts"][number], { kind: K }> }
export const skill = (name: string, text = "Do it step by step.", header = ""): string => `---\nname: ${name}\ndescription: Helps with ${name}.\n${header}---\n${text}\n`
export const MIT = "MIT License\n\nCopyright (c) 2026 Somebody\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\n"

const roots: string[] = []
export const folder = (): string => { const made = mkdtempSync(join(tmpdir(), "daychain-extend-")); roots.push(made); return made }
export const clean = (): void => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) }
export function put(root: string, texts: Texts): void { for (const [path, text] of Object.entries(texts)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text) } }

/** The smallest factory, on disk and with a yes. */
export async function factory(more: Texts = {}): Promise<{ where: Where; root: string; say: () => Promise<Resolution> }> {
  const base = folder(), root = join(base, "todo"), where = { tree: join(root, ".daychain"), home: join(base, "home") }
  mkdirSync(join(root, ".git"), { recursive: true }); mkdirSync(where.home)
  put(where.tree, {
    "factory.yaml": `schemaVersion: "0.2.0"\nname: Todo\nrepositories:\n  - { owner: acme, name: todo }\nextends: daychain/standard\nblueprint: { extends: daychain/way }\nworkerDefaults:\n  model: here/qwen3-coder\n  runner: daychain/node\nx-daychain:\n  judges: same-model\n  providers:\n    here: { speaks: openai, url: "http://localhost:11434/v1", local: true }\n`,
    "imports/daychain.yaml": `source: daychain/daychain@${box.ref}\npath: ${box.path}\nbundles: [standard]\n`,
    "daychain.lock.json": JSON.stringify({ version: 1, daychain: "0.1.0", sources: [{ ...box, alias: "daychain" }], ejected: [] }), ...more,
  })
  const say = async (): Promise<Resolution> => { const now = value(await apply(where, { files: [], says: [] })); return now.toApprove ? value(await approve(where, { digest: now.toApprove, by: "person:owner", via: "app" })) : now }
  const now = await say()
  if (now.state !== "ready") throw new Error(`${now.state}: ${(await resolve(where)).problems.map(item => `${item.file} ${item.what}`).join("; ")}`)
  return { where, root, say }
}
