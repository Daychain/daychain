// What is known about a setting by its name alone: what asks about it, and whether
// the engine follows it. `check`, `config:show` and `trust` all go by this one list.

import type { ProtectionKey, Step } from "./contract"

type Later = { what: string; fix: string; spec: string | null }

const NOT_USED = "Daychain reads it. Nobody who works in the engine today gets it: it has its own words for trying the product, and does not look around first."
/** Read and checked, and not followed yet, each with the true reason. The first that fits counts. */
const LATER: [key: RegExp, what: (name: string) => string, spec: string | null, fix: string][] = [
  [/^brand$/, () => "name and look", null, "Daychain reads and checks it. The app still looks the same for every factory."],
  [/^panels$/, () => "extra views", null, "Daychain reads and checks them. The app does not draw them yet."],
  [/^(?:mcpServers|workerDefaults\.mcpServers)$/, () => "MCP servers", "5.1", "Agents get only the factory's own tools."],
  [/^cloudProviders$/, () => "sign-in at cloud providers", "5.1", "The work is done on this machine, and Daychain signs in nowhere else for it."],
  [/^integrations$/, () => "integrations", "5.1", "Other services are reached as connected services instead: an entry of mcpServers with x-daychain in it."],
  [/^scorerDefaults$/, () => "what scorers start from", "5.1", "Daychain reads and checks scorers. None of them runs yet."],
  [/^workers\/(.+)\/instructions$/, name => `the text of the worker "${name}"`, "5.2", NOT_USED],
  [/^workers\/(.+)\/mcpServers$/, name => `MCP servers of "${name}"`, "5.2", "Agents get only the factory's own tools."],
  [/^workers\/(.+)\/ownRunner$/, name => `the runner of the worker "${name}"`, "5.2", "Only those who write and try the product work in a computer. This one reads what they made, outside of it."],
  [/^workers\/(.+)\/requiredRepos$/, name => `requiredRepos of the worker "${name}"`, "5.2", "Each project has a team of its own today, and nobody works in two at once."],
  [/^workers\/(.+)\/spawnableBy$/, name => `spawnableBy of the worker "${name}"`, "5.2", "Daychain's engine decides who is asked next, and starts no worker because another one asked for it."],
  [/^(.+)\/publishing$/, name => `how the work of ${name} reaches the main branch`, null, "Daychain keeps it and asks for your yes. The engine cannot open a request at a forge yet, so finished work stays in the factory's branch and you merge it yourself."],
  [/^blueprint\/(.+)\/prompt$/, name => `what is said at the step "${name}"`, "5.3", "Daychain reads it. The engine still uses its own words at this step."],
  [/^blueprint\/(.+)\/gates\/.+$/, name => `the words of the gates at the step "${name}"`, "5.3", "The engine asks you at this step, in its own words and every time."],
  [/^skills\/(?!.+\/(?:on|roles)$)(.+)$/, name => `the skill "${name}"`, "4", NOT_USED],
]
export function later(key: string): Later | null {
  for (const [form, what, spec, fix] of LATER) { const found = form.exec(key); if (found) return { what: what(found[1] ?? ""), fix, spec } }
  return null
}
/** A protection that asks about a setting. `part` is the way to it inside the protected value, null when it is all of it. */
export type About = { key: ProtectionKey; part: string[] | null }
type Known = { protections: ReadonlySet<string>; step(stage: string): Step | null; /** The judging roles of a worker, and those that get a skill. */ judges(worker: string): string[]; taught(skill: string): string[]; /** Those that would get it if it were switched on, or if the factory gave it to nobody else. */ meant(skill: string): string[] }

const PROJECT: Record<string, ProtectionKey> = { image: "computer.image", setup: "computer.setup", gate: "computer.gate", services: "computer.services", workdir: "computer.workdir", env: "computer.env", hosts: "computer.hosts", secrets: "computer.secrets", publishing: "publishing" }

/** `project` when it is a setting of one of them; the key is then the part after it. */
export function aboutOf(key: string, project: boolean, { protections, step, judges, taught, meant }: Known): About[] {
  const one = (key: ProtectionKey, ...part: string[]): About => ({ key, part: part.length ? part : null })
  if (project && PROJECT[key]) return [one(PROJECT[key])]
  if (protections.has(key)) return [one(key as ProtectionKey)]
  if (key === "networkPolicy") return [one("computer.hosts")]
  if (key === "mcpServers" || (key.startsWith("connectors/") && !/\/limits\.(?!dayUsd$)/.test(key))) return [one("connectors")]
  if (key === "manner") return [one("judging", "manner")]
  const [, group = "", name = "", field = ""] = /^(checks|blueprint|workers|skills)\/(.+?)(?:\/(worker|prompt|gates\/.+|model|ladder|instructions|on|roles))?$/.exec(key) ?? []
  if (group === "checks") return [one("computer.checks", name)]
  if (group === "blueprint") return [field.startsWith("gates/") && ["agree", "land"].includes(step(name) ?? "") ? one("gates", `${name}/${field.slice(6)}`) : one("blueprint", "stages", name)]
  if (group === "skills") return (field ? meant(name) : taught(name)).map(role => one("judging", role, "skills", name.split("/").at(-1)!))
  if (group === "workers" && field === "instructions") return judges(name).map(role => one("judging", role, field))
  if (group === "workers" && (field === "model" || field === "ladder")) return [...judges(name).map(role => one("judges.models", role)), one("harnesses")]
  if (key.startsWith("providers.")) return [one("providers", key.slice(10))]
  return key.startsWith("models.") ? [one("prices", key.slice(7))] : []
}
