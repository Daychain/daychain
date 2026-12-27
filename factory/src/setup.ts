// A new factory: the few files that follow from what a look at the repository
// showed and from what the person answered.

import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { defaultLimits } from "../../engine/src/computer/recipe"
import { alike } from "../../engine/src/judges"
import { oneLine } from "../../engine/src/text"
import { box, starterFiles, version } from "./box"
import type { Answers, Change, FileChange, Found, Lock, ModelChoice, Problem, Recipe, Result, Where } from "./contract"
import { digest, type Files, FilesFault, same, textOf } from "./files"
import { modelName } from "./guard"
import { resolveFiles } from "./resolve"
import { LOCK } from "./shelf"
import { program } from "./settings"
import { prefixOf, siteOf, TREE } from "./site"
import { State } from "./state"
import { block, flow, lineOf, money, word } from "./text"
import { current, LEFTOVER } from "./write"

const problem = (what: string, fix: string, file: string | null = null): Problem => ({ level: "error", file, line: null, what, fix, spec: null })

// ── Set up ───────────────────────────────────────────────────────────────────

const RUNNER = "project"

export async function setUp(where: Where, found: Found, answers: Answers): Promise<Result<Change>> {
  if (existsSync(join(where.tree, "factory.yaml"))) return { ok: false, problems: [problem("there already is a factory here", "Change it with an editor or with the other commands. daychain config:show prints it.")] }
  const site = siteOf(where.tree), { root } = site, inside = site.kind === "inside", prefix = prefixOf(where.tree, site)
  const starter = answers.starter ? startOf(answers.starter) : null
  const there = existsSync(root) ? readdirSync(root) : [], left = there.filter(name => LEFTOVER.test(name))
  if (starter && there.some(name => name !== ".git" && name !== TREE && !left.includes(name))) return { ok: false, problems: [problem("this folder is not empty", "A starter needs a new folder. For a project that exists, use daychain init.")] }

  const recipe = starter?.recipe ?? found.recipe, runner = starter?.runner ?? runnerOf(recipe, found.gate), tree: Record<string, string> = {}
  const same = answers.judge === null || alike(answers.judge, answers.maker), about = oneLine(answers.about.replace(/\p{Cf}/gu, ""), 400)
  const gates = { careful: { land: { a_look_first: { prompt: "Show what changes for the people who use this, in a picture or three sentences. Ask whether it may go in.", outputs: "'yes', or 'send back' with a reason." } } }, balanced: null, "hands-off": { agree: { your_yes: null } } }[answers.preset]
  const extra = {
    judges: same ? "same-model" : undefined, budgets: answers.dayUsd === program.doc("settings", "standard")!.value["x-daychain"].budgets.dayUsd ? undefined : { dayUsd: answers.dayUsd },
    autonomy: answers.preset === "hands-off" ? { intake: "auto" } : undefined, providers: Object.keys(answers.providers).length ? answers.providers : undefined,
  }
  const { owner, name, codeForge } = found.repository, forge = codeForge !== null && codeForge !== "github" ? codeForge : null
  tree["factory.yaml"] = lines([
    'schemaVersion: "0.2.0"', `name: ${word(oneLine(answers.name.replace(/\p{Cf}/gu, ""), 80))}`, ...(about && about !== answers.name ? [`description: ${word(about)}`] : []),
    ...(forge ? [`codeForges: ${flow([forge])}`] : []), "repositories:", `  - ${flow({ owner, name })}`,
    "extends: daychain/standard", ...block("blueprint", { extends: "daychain/way", ...(gates ? { gateOverrides: gates } : {}) }),
    "workerDefaults:", ...modelLines(answers.maker, answers.providers).map(line => `  ${line}`), `  runner: ${runner.name}`, ...(recipe?.secrets.length ? [`  secrets: ${flow(recipe.secrets)}`] : []),
    recipe?.allowHosts.length ? `networkPolicy: ${flow({ allowedHosts: recipe.allowHosts })}` : "networkPolicy: { allowedHosts: [] }",
    ...(Object.values(extra).some(item => item !== undefined) ? block("x-daychain", extra) : []),
  ])
  tree["imports/daychain.yaml"] = lines([`source: ${forge ? box.source : box.source.replace(/^github\.com:/, "")}@${box.ref}`, `path: ${box.path}`, "bundles: [standard]"])
  if (runner.text) tree[`runners/${RUNNER}.yaml`] = runner.text
  if (answers.judge) for (const judge of ["reviewer", "signer"]) tree[`workers/@daychain/${judge}/worker.md`] = lines(["---", `extends: daychain/${judge}`, ...modelLines(answers.judge, answers.providers), "---"])
  tree[LOCK] = lockText({ version: 1, daychain: version, sources: [{ ...box, alias: "daychain" }], ejected: [] })

  // Whatever was typed, the result has to be a factory that can be read.
  const files: Files = new Map(Object.entries(tree).map(([path, text]) => [path, new TextEncoder().encode(text)]))
  const draft = resolveFiles(files, { ...site, address: null }, new State(where).machine())
  const wrong = draft.problems.filter(item => item.level === "error" || (item.level === "refused" && item.file !== `runners/${RUNNER}.yaml`))
  if (wrong.length) return { ok: false, problems: wrong }

  const written: FileChange[] = [...(starter?.files ?? []), ...Object.entries(tree).map(([path, text]) => ({ path: `${prefix}${path}`, content: text }))].map(file => ({ ...file, before: null }))
  const pointer = inside ? pointAt(root, written) : {}
  return {
    ok: true,
    value: {
      files: pointer.file ? [...written, pointer.file] : written,
      says: [
        `Work goes into the branch "${program.doc("settings", "standard")!.value["x-daychain"].branch}" and never into your main branch.`,
        { careful: "You agree on what \"done\" means, and you see every finished change before it goes in.", balanced: "You agree on what \"done\" means. Finished changes then go in by themselves.", "hands-off": "It begins without asking, also with reports from outside, and finished changes go in by themselves." }[answers.preset] + " Law, promises, data, weaker protections and going live always wait for you.",
        `It may spend ${money(answers.dayUsd)} in a day.`,
        answers.judge === null || answers.judge.model === answers.maker.model ? `${modelName(answers.maker)} does the work and judges it, in a fresh start. That is a weaker check than a second model.`
          : `${modelName(answers.maker)} does the work, and ${modelName(answers.judge)} judges it.${same ? " That may be the same model, which is a weaker check than a second one." : ""}`,
        ...(runner.unfinished ? [`Daychain does not know how this project is tested. Fill in ${prefix}runners/${RUNNER}.yaml before the first goal.`] : []),
        ...(pointer.says ? [pointer.says] : []),
        ...(left.length ? [`An earlier run was stopped halfway and left ${left.join(" and ")} in this project. Nothing uses ${left.length > 1 ? "them" : "it"}, so you can remove ${left.length > 1 ? "them" : "it"}.`] : []),
      ],
    },
  }
}

const lines = (all: string[]): string => `${all.join("\n")}\n`
export const lockText = (lock: Lock): string => `${JSON.stringify(lock, null, 2)}\n`

/** The short form where the spec's own `model` says it all. */
function modelLines({ harness, provider, model, effort }: ModelChoice, providers: Answers["providers"]): string[] {
  if (provider !== null && harness === "pi" && !effort && Object.hasOwn(providers, provider)) return [`model: ${word(`${provider}/${model}`)}`]
  return block("harness", { type: harness === "claude" ? "claude-code" : harness, model, reasoningLevel: effort || undefined, "x-daychain": provider ? { provider } : undefined })
}

type Runner = { name: string; text: string | null; unfinished: boolean }

/** The runner of the box when it fits, otherwise a file with only what is different. */
function runnerOf(recipe: Recipe | null, gate: string | null): Runner {
  if (!recipe || !Object.keys(recipe.checks).length || !gate) return { name: RUNNER, unfinished: true, text: unfinished(recipe) }
  const near = program.names("runners").find(name => imageOf(name) === recipe.image.split(":")[0]), base = near ? program.doc("runners", near)!.value : null, extra = base?.["x-daychain"] ?? {}
  const own = {
    description: near ? undefined : "The computer this project is built and tested in.",
    instanceShape: { vcpus: Math.max(1, Math.ceil(recipe.limits.cpus)), memoryGb: Math.max(1, Math.ceil(recipe.limits.memoryMb / 1024)) },
    platform: { os: "linux", linux: { dockerImage: recipe.image } },
    setupCommands: recipe.setup.map(lineOf),
  }
  const { cpus: _, memoryMb: __, ...limits } = recipe.limits, more = Object.fromEntries(Object.entries(limits).filter(([key, item]) => item !== (extra.limits?.[key] ?? (defaultLimits as Record<string, number>)[key])))
  const services = recipe.services.map(({ name, command, port, ready, readySeconds }) => ({ name, command, ...(port === null ? {} : { port }), ...(ready === null ? {} : { ready }), ...(readySeconds === 60 ? {} : { readySeconds }) }))
  const ours = {
    // Left out, it is found by itself. A runner that this one builds on names its own, which is not there when the project has no test.
    checks: recipe.checks, gate: extra.gate === undefined && (gate === "test" || Object.keys(recipe.checks).length === 1) ? undefined : gate, services: services.length ? services : undefined,
    workdir: recipe.workdir === "/work" ? undefined : recipe.workdir, env: Object.keys(recipe.env).length || extra.env ? recipe.env : undefined, limits: Object.keys(more).length ? more : undefined,
  }
  const differs = <T extends Record<string, unknown>>(values: T, from: Record<string, unknown>): Partial<T> => Object.fromEntries(Object.entries(values).filter(([key, item]) => item !== undefined && !(key in from && same(item, from[key])))) as Partial<T>
  const spec = differs(own, base ?? {}), daychain = differs(ours, extra)
  if (near && !Object.keys(spec).length && !Object.keys(daychain).length) return { name: `daychain/${near}`, text: null, unfinished: false }
  return { name: RUNNER, unfinished: false, text: lines([...(near ? [`extends: daychain/${near}`] : []), ...Object.entries(spec).flatMap(([key, item]) => block(key, item)), ...(Object.keys(daychain).length ? long("x-daychain", daychain) : [])]) }
}
const imageOf = (name: string): string => program.doc("runners", name)!.value["platform"].linux.dockerImage.split(":")[0]
const long = (key: string, value: Record<string, unknown>): string[] => [`${key}:`, ...Object.entries(value).flatMap(([name, item]) => (name === "services" ? [`  ${name}:`, ...(item as unknown[]).map(service => `    - ${flow(service)}`)] : block(name, item, "  ")))]

const unfinished = (recipe: Recipe | null): string => lines([
  "# Fill this in: how this project is prepared and tested. Then run daychain check.",
  "description: The computer this project is built and tested in.",
  ...block("platform", { os: "linux", linux: { dockerImage: recipe?.image ?? "debian:bookworm-slim" } }),
  "# What has to be installed first, for example: [make deps]",
  `setupCommands: ${flow(recipe?.setup.map(lineOf) ?? [])}`,
  "x-daychain:",
  "  # The command that has to pass before a change goes in, for example:",
  "  # checks: { test: [make, test] }",
  "  checks: {}",
])

/** A project to begin from, with the runner that fits it. */
function startOf(name: string): { files: { path: string; content: string }[]; runner: Runner; recipe: Recipe | null } {
  const files = [...starterFiles].filter(([path]) => path.startsWith(`${name}/`)).map(([path, bytes]) => ({ path: path.slice(name.length + 1), content: textOf(bytes)! }))
  return { files, recipe: null, runner: { name: RUNNER, text: textOf(starterFiles.get(`${name}.runner.yaml`)!)!, unfinished: false } }
}

const POINTER = "This project is worked on by a Daychain factory, described in `.daychain/`.\nTo change the factory, run `daychain guide` first.\n"
/** Two lines for a coding agent, in the file that they read. */
function pointAt(root: string, written: FileChange[]): { file?: FileChange; says?: string } {
  const mine = written.find(file => file.path === "AGENTS.md")
  if (mine) { mine.content = `${mine.content}\n${POINTER}`; return {} }
  let now: Uint8Array | null
  try { now = current(root, "AGENTS.md") } catch (error) {
    if (!(error instanceof FilesFault)) throw error
    return { says: `AGENTS.md ${error.message}, so it stays as it is. Add this to it yourself, for the coding agents that read it: ${POINTER.trim().replace("\n", " ")}` }
  }
  const text = now && textOf(now)
  if (now && (text === null || text.includes("daychain guide"))) return {}
  const end = now && Buffer.from(now).includes("\r\n") ? "\r\n" : "\n"
  return { file: { path: "AGENTS.md", content: `${text ? `${text.trimEnd()}\n\n` : ""}${POINTER}`.replace(/\r?\n/g, end), before: now && digest(now) } }
}
