// Finds out what a project is made with, how it is checked and how it starts.
// Files are read and nothing is run. What was not found is said, never guessed
// in silence.

import { lstatSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { RecipeError, validateRecipe } from "../../../engine/src/computer/recipe"
import type { Found, Recipe, Result, Said } from "../contract"
import { forgeOf } from "../library"
import { program } from "../settings"
import { addressAt, TREE } from "../site"
import { wordsOf } from "../text"
import { deno, node } from "./node"
import { type Draft, inside, type Language, type Start } from "./draft"
import { dotnet, elixir, go, java, madeBy, neighbours, php, ruby, rust, swift } from "./others"
import { python } from "./python"
import { openRepo, parse, parsed, type Repo } from "./repo"

const languages: Language[] = [node, deno, python, go, rust, ruby, php, java, dotnet, elixir, swift]

export async function look(project: string, said: Said = {}): Promise<Result<Found>> {
  const no = (what: string, fix: string): Result<Found> => ({ ok: false, problems: [{ level: "error", file: null, line: null, what, fix, spec: null }] })
  if (exists(project) && !exists(project)!.isDirectory()) return no(`${project} is not a folder`, "Go into the project first.")
  const repo = openRepo(project), { draft, from, notes } = draftOf(repo)
  const checks: Record<string, string[]> = said.check ? { ...draft?.checks, test: wordsOf(said.check) } : draft?.checks ?? {}
  const start: Start | null = said.start && said.port ? { command: wordsOf(said.start), port: said.port } : draft?.start && said.port ? { ...draft.start, port: said.port } : draft?.start ?? null
  // Somebody who says how the project is tested is believed, also about files that nobody recognizes.
  const guessed = !said.image && !draft?.image && checks["test"] && said.check ? imageFor(checks["test"][0]!) : null
  const image = said.image ?? draft?.image ?? guessed
  if (guessed) notes.push(`Your check runs in ${guessed}. Name another image with --image when it needs one.`)
  const gate = checks["test"] ? "test" : checks["build"] ? "build" : null

  if (draft && image && !gate) notes.push("No way to test or build this project was found.")
  else if (draft && gate === "build") notes.push("No tests were found, so for now a change only has to build.")
  if ((draft || guessed) && image && !start) notes.push(draft?.noStart ?? "Nothing says how the product starts, so nobody can try it in a browser yet.")
  const beside = neighbours(repo)
  if (beside.length) notes.push(`Its compose file also starts ${beside.join(", ")}. A computer of the factory does not have ${beside.length > 1 ? "those" : "that"} yet, so checks that need ${beside.length > 1 ? "them" : "it"} will fail.`)

  let recipe: Recipe | null
  try {
    recipe = image === null ? null : validateRecipe({
      image, setup: draft?.setup ?? [], checks, env: draft?.env ?? {}, allowHosts: [...new Set(draft?.hosts ?? [])],
      services: start ? [{ name: "app", command: start.command, port: start.port, ready: start.ready ?? "/", readySeconds: 120 }] : [],
      limits: { cpus: 1, memoryMb: draft?.memoryMb ?? 1024, ...(draft?.pids ? { pids: draft.pids } : {}) },
    })
  } catch (error) {
    if (!(error instanceof RecipeError)) throw error
    return no(error.problems.join(" "), "Correct what you typed, or what the project says.")
  }
  return { ok: true, value: { factory: exists(join(project, TREE)) !== undefined, repository: repositoryAt(project), about: aboutOf(repo), made: draft && (draft.manager ? `${draft.language} with ${draft.manager}` : draft.language), from, recipe, gate, notes } }
}

const runs: Record<string, string> = { npm: "node", npx: "node", node: "node", yarn: "node", pnpm: "node", corepack: "node", python: "python", python3: "python", pytest: "python", pip: "python", cargo: "rust", rustc: "rust" }
const ready: Record<string, string> = { bun: "oven/bun:1", bunx: "oven/bun:1", deno: "denoland/deno:debian", go: "golang:1.26-bookworm" }
/** The computer in which a command is likely to be found. */
function imageFor(command: string): string {
  const runner = Object.hasOwn(runs, command) ? runs[command]! : null
  return runner ? program.doc("runners", runner)!.value["platform"].linux.dockerImage : Object.hasOwn(ready, command) ? ready[command]! : "debian:bookworm-slim"
}

function draftOf(repo: Repo): { draft: Draft | null; from: string | null; notes: string[] } {
  const here = candidates(repo)
  if (here.length) {
    const [first, ...rest] = here as [Candidate, ...Candidate[]], draft = first.language.detect(repo, first.manifest)
    const made = !draft.checks["test"] && madeBy(repo)
    if (made) draft.checks = { ...draft.checks, test: made }
    return { draft, from: first.manifest, notes: [...unread(repo, first.manifest), ...draft.notes, ...others(repo, first, rest.filter(item => item.count > 0))] }
  }

  // No project in the root: maybe it is one folder down.
  const folders = [...new Set(repo.files.filter(file => file.includes("/")).map(file => file.slice(0, file.indexOf("/"))))]
  const below = folders.flatMap(folder => candidates(repo.at(folder)).slice(0, 1).map(item => ({ folder, ...item }))).sort((a, b) => b.count - a.count)
  const main = below[0]
  if (!main) {
    const made = madeBy(repo)
    return { draft: null, from: null, notes: [made ? 'The language was not recognized. The Makefile has a "test" target: "make test" may be the check.' : "Daychain does not know what this project is made with."] }
  }
  const draft = main.language.detect(repo.at(main.folder), main.manifest), move = (command: string[]) => inside(main.folder, command)
  return {
    draft: { ...draft, setup: draft.setup.map(move), checks: Object.fromEntries(Object.entries(draft.checks).map(([name, command]) => [name, move(command)])), start: draft.start && { ...draft.start, command: move(draft.start.command) } },
    from: `${main.folder}/${main.manifest}`,
    notes: [...unread(repo, `${main.folder}/${main.manifest}`), ...draft.notes, ...(below.length > 1 ? [`There are several projects here: ${below.map(item => item.folder).join(", ")}. The checks are those of ${main.folder}, the largest one; the others are not checked yet.`] : [])],
  }
}

const unread = (repo: Repo, manifest: string): string[] => (/\.(jsonc?|toml)$|^Pipfile$/.test(manifest) && parse(repo, manifest) === null ? [`${manifest} cannot be read, because there is a mistake in it. What it says is not known here.`] : [])

/** What the project is made with besides the main language, at the top or in any folder. Nothing checks it, so it is named. */
function others(repo: Repo, main: Candidate, top: Candidate[]): string[] {
  // Deno and Node share their files, and most projects have a package.json for one small tool.
  const other = (language: Language): boolean => language !== main.language && !([node, deno].includes(language) && [node, deno].includes(main.language))
  const deeper = languages.filter(language => !top.some(item => item.language === language)).flatMap(language => {
    const patterns = language.manifests.map(pattern => new Bun.Glob(pattern))
    const manifest = repo.files.find(file => file.includes("/") && patterns.some(pattern => pattern.match(basename(file))) && repo.files.some(source => source.startsWith(`${dirname(file)}/`) && language.sources.test(source)))
    return manifest ? [{ language, manifest }] : []
  })
  const found = [...top, ...deeper].filter(item => other(item.language)).map(item => `${item.language.name} (${item.manifest})`)
  return found.length ? [`There is also ${found.join(" and ")} here. The computer and the checks are made for ${main.language.name}, so nothing checks the rest yet. If both are needed, name another image and other checks.`] : []
}

type Candidate = { language: Language; manifest: string; count: number }
/** The languages of a folder, the one with most source files first. */
function candidates(repo: Repo): Candidate[] {
  return languages.flatMap(language => {
    const manifest = language.manifests.map(pattern => repo.files.find(file => (pattern.includes("*") ? new Bun.Glob(pattern).match(file) : file === pattern))).find(file => file !== undefined)
    return manifest ? [{ language, manifest, count: repo.files.filter(file => language.sources.test(file)).length + (language === deno ? 0.5 : 0) }] : []
  }).sort((a, b) => b.count - a.count)
}

/** The first sentence of the README that says something, or the description in a manifest. */
function aboutOf(repo: Repo): string | null {
  const readme = repo.files.find(file => /^readme(\.(md|markdown|rst|txt))?$/i.test(file))
  const paragraphs = (readme ? repo.text(readme)! : "").replaceAll("\r", "").replace(/^---\n[\s\S]*?\n---\n/, "").replace(/```[\s\S]*?```|<!--[\s\S]*?-->|<(h\d)[\s\S]*?<\/\1>|<[^>]*>/gi, "").split(/\n\s*\n/)
  for (const paragraph of paragraphs) {
    const lines = paragraph.trim().split("\n").filter(line => !/^\s*(#|[=\-*_~^]{3,}|!\[|\[!\[|\[[^\]]+\]:|[-*+] |\d+\. |\||>|\.\. |:)/.test(line))
    const text = plainText(lines.join(" ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, "$1"))
    // What leads to a list says nothing without it, and one framework leaves a text about READMEs in every project.
    if (/\w.* .*\w/.test(text) && text.length >= 12 && !text.endsWith(":") && !text.startsWith("This README would normally document")) return sentence(text)
  }
  const manifests = [parsed(repo, "package.json"), parsed(repo, "composer.json"), parsed(repo, "pyproject.toml")["project"], parsed(repo, "Cargo.toml")["package"]] as ({ description?: unknown } | undefined)[]
  const description = manifests.map(manifest => manifest?.description).find((text): text is string => typeof text === "string" && text.trim() !== "")
  return description ? sentence(plainText(description)) : null
}
const plainText = (text: string): string => text.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim()
function sentence(text: string): string {
  const first = /^.{20,200}?[.!?](?= |$)/u.exec(text)?.[0] ?? text
  return first.length <= 200 ? first : `${first.slice(0, 199).replace(/\s+\S*$/, "")}…`
}

function repositoryAt(project: string): Found["repository"] {
  const [host, path] = addressAt(project)?.split(":") ?? [], cut = path?.lastIndexOf("/") ?? -1
  return host && path ? { owner: path.slice(0, cut), name: path.slice(cut + 1), codeForge: forgeOf(host) } : { owner: "local", name: basename(resolve(project)), codeForge: null }
}
const exists = (path: string) => lstatSync(path, { throwIfNoEntry: false })
