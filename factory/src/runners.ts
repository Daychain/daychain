// Puts a runner together and turns it into the recipe of the engine's computer.

import { RecipeError, validateRecipe } from "../../engine/src/computer/recipe"
import type { Origin, Recipe } from "./contract"
import { Ledger } from "./ledger"
import type { Found, Library } from "./library"
import { check } from "./spec"
import type { Fields } from "./shelf"
import { chainOf } from "./workers"

export type Runner = { key: string; top: Found; value: Fields; /** Who said what, by the names that the spec and Daychain use. */ ledger: Ledger }

export function readRunner(library: Library, top: Found): Runner | null {
  const chain = chainOf(library, "runners", top)
  if (!chain) return null
  let value: Fields = {}
  const ledger = new Ledger()
  for (const { shelf, doc } of chain) {
    const { extends: _, platform, "x-daychain": extra, ...rest } = doc.value, before: Fields = value["platform"] ?? {}
    const other = platform?.["os"] !== undefined && platform["os"] !== (before["os"] ?? "linux")
    value = {
      ...value, ...rest,
      ...(platform ? { platform: { ...(other ? {} : before), ...platform } } : {}),
      ...(extra ? { "x-daychain": { ...value["x-daychain"], ...extra, ...(extra.limits ? { limits: { ...value["x-daychain"]?.limits, ...extra.limits } } : {}) } } : {}),
    }
    for (const [key, item] of Object.entries(rest)) ledger.set(key, item, shelf.origin(doc.file, doc.line(key)))
    for (const [key, item] of Object.entries(platform ?? {})) ledger.set(key, item, shelf.origin(doc.file, doc.line("platform", key)))
    for (const [key, item] of Object.entries(extra ?? {})) ledger.set(key, item, shelf.origin(doc.file, doc.line("x-daychain", key)))
  }
  // The rules for each system hold for the result as well as for each file.
  const faults = chain.length > 1 ? check("runner.schema.json", value) : []
  for (const fault of faults) top.shelf.problem("error", top.doc.file, top.doc.line(...fault.at), `together with what it builds on, ${fault.at.join(".") || "this runner"} ${fault.what}`, "Correct it here. The parts of a runner have to fit the same system.", "5.5")
  return faults.length ? null : { key: top.key, top, value, ledger }
}

const ARCH: Record<string, string> = { arm64: "aarch64", x64: "x86_64" }
/** The one check, or the one that is called "test". */
const gateOf = (extra: Fields): string | null => { const names = Object.keys(extra["checks"] ?? {}); return extra["gate"] ?? (names.length === 1 ? names[0]! : names.includes("test") ? "test" : null) }
/** These decide which program really runs, so a check could look the same and be another one. */
const SWITCHES = /^(PATH|NODE_OPTIONS|NODE_PATH|NODE_REPL_EXTERNAL_MODULE|BUN_OPTIONS|BASH_ENV|ENV|SHELL|SHELLOPTS|IFS|LD_\w+|DYLD_\w+|PYTHON(STARTUP|PATH|HOME|INSPECT|BREAKPOINT)|PERL5(LIB|OPT|DB)|RUBY(OPT|LIB)|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|JDK_JAVA_OPTIONS|GIT_\w+|RUSTC|RUSTC_\w*WRAPPER|CARGO_BUILD_RUSTC\w*|NPM_CONFIG_\w+|GOFLAGS|MAKEFLAGS)$/i

/** `from` says who asked for the hosts and the secrets, for a problem with them. */
export type Repo = { id: string; hosts: string[]; secrets: string[]; from: { hosts: Origin | null; secrets: Origin | null } }

/** The recipe for one repository, or null after a problem. */
export function recipeOf(runner: Runner, { id, hosts, secrets, from }: Repo): { recipe: Recipe; gate: string } | null {
  const { value, top: { shelf, doc }, ledger } = runner, extra: Fields = value["x-daychain"] ?? {}, platform: Fields = value["platform"] ?? {}
  const at = (key: string): [string, number | null] => { const origin = ledger.last(key)?.origin; return origin && origin.layer === shelf.at.layer && origin.alias === shelf.at.alias ? [origin.file!, origin.line] : [doc.file, null] }
  let fine = true
  const no = (level: "error" | "refused", key: string, what: string, fix: string, section: string | null = null): void => { fine = false; shelf.problem(level, ...at(key), what, fix, section) }
  const os = platform["os"] ?? "linux", own = ARCH[process.arch] ?? process.arch
  if (os !== "linux") { no("refused", "os", `a computer with ${os === "macos" ? "macOS" : "Windows"} for ${id}`, "Daychain makes Linux computers. Use platform: { os: linux, linux: { dockerImage: ... } }.", "5.5"); return null }
  if (platform["arch"] && platform["arch"] !== own) no("refused", "arch", `a computer of the kind ${platform["arch"]} for ${id}`, `This machine is ${own}. Take out arch, and the computer is the same kind as the machine.`, "5.5")
  if (platform["linux"]?.registryCredentialSecretName) shelf.problem("shown", ...at("linux"), "registryCredentialSecretName", "Daychain does not fetch images. The image has to be on this machine already.", "5.5")
  if (value["capabilities"]?.computerUse) shelf.problem("shown", ...at("capabilities"), "computerUse", "The computers have no screen for those who make something. The user tester has a browser of its own.", "5.5")

  const gate = gateOf(extra), names = Object.keys(extra["checks"] ?? {})
  if (!names.length) no("refused", "checks", `the runner of ${id} has no check`, "Nothing is merged without one. Add the command that tests this project, for example x-daychain: { checks: { test: [npm, test] } }.")
  else if (gate === null || !names.includes(gate)) no("refused", "gate", gate === null ? "it is not clear which check a merge has to pass" : `the gate "${gate}"`, `Write x-daychain: { gate: ... } with one of: ${names.join(", ")}.`)
  for (const name of Object.keys(extra["env"] ?? {})) if (SWITCHES.test(name)) no("refused", "env", `the setting ${name} in env`, "It can change which program a check really runs. Put it into the command that needs it.")

  const setup: string[] = (value["setupCommands"] ?? []).filter((command: string | null) => command !== null)
  for (const command of setup) {
    if (/^\s*(cd|export|set|source|\.)\s[^;&|\n]*$/.test(command)) shelf.problem("warning", ...at("setupCommands"), `the setup command ${JSON.stringify(command)} has no effect`, "Every command starts anew in the project's folder. Join it to the command that needs it with &&.", "5.5")
    if (/\/workspace\b/.test(command)) shelf.problem("warning", ...at("setupCommands"), `the setup command ${JSON.stringify(command)} names /workspace`, `The project is in ${extra["workdir"] ?? "/work"} here, and commands start there.`, "5.5")
  }
  const shape: { vcpus: number; memoryGb: number } = value["instanceShape"] ?? { vcpus: 1, memoryGb: 1 }
  try {
    const recipe = validateRecipe({
      image: platform["linux"].dockerImage, ...(extra["workdir"] ? { workdir: extra["workdir"] } : {}), setup: setup.map(command => ["sh", "-c", command]),
      services: extra["services"] ?? [], checks: extra["checks"] ?? {}, env: extra["env"] ?? {}, secrets, allowHosts: hosts, limits: { cpus: shape.vcpus, memoryMb: shape.memoryGb * 1024, ...extra["limits"] },
    })
    return fine ? { recipe, gate: gate! } : null
  } catch (error) {
    if (!(error instanceof RecipeError)) throw error
    for (const problem of error.problems) {
      const [, field = "", rest = problem] = /^([A-Za-z]+)\S* (.+)$/s.exec(problem) ?? []
      const [key, name] = ({ image: ["linux", "dockerImage"], setup: ["setupCommands", "setupCommands"], limits: ["instanceShape", problem.split(" ")[0]!], allowHosts: ["", "networkPolicy.allowedHosts"], secrets: ["", "secrets"] } as Record<string, [string, string]>)[field] ?? [field, problem.split(" ")[0]!]
      const asked = field === "allowHosts" ? from.hosts : field === "secrets" ? from.secrets : null
      if (asked) shelf.report({ level: "error", file: asked.file, line: asked.line, what: `${name} for ${id} ${rest}`, fix: "Correct this line.", spec: null })
      else no("error", key, `${name} for ${id} ${rest}`, "Correct this line.")
    }
    return null
  }
}
