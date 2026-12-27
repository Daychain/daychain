// Works out changes to the parts of a factory. Nothing here writes to a repository;
// apply() does, after a person has seen the change.

import { expand, FIXED, type Graph } from "./blueprint"
import { box, boxFiles, version } from "./box"
import type { Change, Described, Lock, LockedSource, Problem, Result, Setting, Upgrade, Where } from "./contract"
import { fetchSource, FetchFault } from "./fetch"
import { digest, type Files, FilesFault, same, textOf } from "./files"
import { isBox, type Import, type Library, type Named, refOf, spell } from "./library"
import { spelled } from "./models"
import type { Reading } from "./read"
import { lockText } from "./setup"
import { type Fields, type Kind, LOCK, SHARED, type SharedKind, Shelf } from "./shelf"
import { changes } from "./guard"
import { block, flow, word } from "./text"
import { change, changed, differing, imagine, no, open, type Texts, tried } from "./tried"
import { written } from "./workers"

const lines = (all: string[]): string => `${all.join("\n")}\n`
/** The most an update shows of what became different. */
const MOST_LINES = 200
const NAME = /^[a-z0-9]([a-z0-9_-]{0,62}[a-z0-9])?$/i

/** Refused when it would break something, with the reason. */
function checkedChange(reading: Reading, where: Where, texts: Texts, says: string[]): Result<Change> { const made = tried(reading, where, texts, says); return made.ok ? { ok: true, value: made.value.change } : made }

// ── Make ─────────────────────────────────────────────────────────────────────

/** The file that somebody's own words make. `from`: the shared worker that it adds to. */
function describe(part: "worker" | "skill" | "runner", name: string, from: string | null, { about, says, models = [], roles = [] }: Described): string | { what: string; fix: string } {
  const wrong = part === "runner" ? "a computer cannot be made from words" : part === "skill" && models.length ? "a skill has no model" : part === "worker" && roles.length ? "a worker is not given to roles" : null
  if (wrong) return { what: wrong, fix: part === "runner" ? "Give the whole file, or leave the words out and change its settings afterwards." : part === "skill" ? "Whoever uses it works with the model they have." : "Say which step of the work it does." }
  if (!about?.trim() && !from) return { what: `nobody would know what this ${part} is for`, fix: part === "skill" ? "Say in one sentence when it helps." : "Say it in one sentence." }
  if (!says?.trim() && !from) return { what: `the ${part} has nothing to say`, fix: part === "skill" ? "Say what to do then." : "Say what its work is, what a good result looks like, and when to ask." }
  const [first, ...stronger] = models.map(spelled), head = part === "skill"
    ? [`name: ${name}`, `description: ${word(about!.trim())}`, ...(roles.length ? block("metadata", { roles: roles.join(" ") }) : [])]
    : [...(from ? [`extends: ${from}`] : []), ...(about?.trim() ? [`description: ${word(about.trim())}`] : []), ...(first ? block("harness", first) : []), ...block("x-daychain", { ...(from ? {} : { names: [`${name[0]!.toUpperCase()}${name.slice(1)}`] }), ...(stronger.length ? { ladder: stronger } : {}) }).filter(line => line !== "x-daychain: {}")]
  return lines(["---", ...head, "---", ...(says?.trim() ? [says.trim()] : [])])
}

export async function make(where: Where, part: "worker" | "skill" | "runner", name: string, given?: string | Described): Promise<Result<Change>> {
  const opened = await open(where)
  if ("ok" in opened) return opened
  const { reading, library } = opened, plain = name.replace(/^@/, "").split("/").at(-1)!, alias = name.includes("/") ? name.replace(/^@/, "").split("/")[0]! : null
  if (!NAME.test(plain) || (part === "skill" && plain !== plain.toLowerCase().replaceAll("_", "-"))) return no(`the name ${JSON.stringify(name)} cannot be used`, part === "skill" ? "Use small letters, digits and dashes." : "Use letters, digits, dashes and underscores.")
  const kind = `${part}s` as "workers" | "skills" | "runners", from = part === "skill" ? null : [...library.imports.values()].find(item => (!alias || item.alias === alias) && item.selected[kind as SharedKind].has(plain)) ?? null
  if (alias && !from) return no(`there is no ${part} "${plain}" in "${alias}"`, `Imports here: ${[...library.imports.keys()].join(", ") || "none"}. For a new one, leave out the part before the slash.`)

  const path = part === "skill" ? `skills/${plain}/SKILL.md` : part === "runner" ? `runners/${from ? `@${from.alias}/` : ""}${plain}.yaml` : `workers/${from ? `@${from.alias}/` : ""}${plain}/worker.md`
  if (reading.files.has(path)) return no("this file is there already", "Change it, or take it away first.", path)
  const text = typeof given === "object" ? describe(part, plain, from && `${from.alias}/${plain}`, given) : given
  if (typeof text === "object") return no(text.what, text.fix)
  const model = [...library.imports.values()].find(item => item.selected.runners.size), base = model && `${model.alias}/${[...model.selected.runners][0]}`
  const texts = {
    skill: lines(["---", `name: ${plain}`, "description: When this helps, in one sentence. Agents see only this until they open the skill.", "---", "Write here, step by step, what to do. For example:", "", "1. Read docs/style.md first.", "2. Change one page, and look at it in the browser.", "3. Say what you saw."]),
    worker: from
      ? lines(["---", `extends: ${from.alias}/${plain}`, "# model: another-model", "---", "What you write here is added to what Daychain tells this worker. For example:", "", "- Prices are always shown with tax."])
      : lines(["---", "description: What this worker is for, in one sentence.", "# model: another-model", "x-daychain:", `  names: [${plain[0]!.toUpperCase()}${plain.slice(1)}]`, "---", "You are a colleague in this team. Say here what the work is, what a good result looks like, and when to ask."]),
    runner: from
      ? lines([`extends: ${from.alias}/${plain}`, "# Only what is different here, for example:", "instanceShape: { vcpus: 2, memoryGb: 4 }"])
      : lines([...(base ? [`extends: ${base}`] : ["description: The computer this project is built and tested in.", 'platform: { os: linux, linux: { dockerImage: "node:26.15.0-bookworm-slim" } }']), "# How the project is prepared, for example: [npm ci]", "setupCommands: []", "x-daychain:", "  # The commands that have to pass before a change goes in.", "  checks: { test: [npm, test] }"]),
  }
  const next = {
    skill: typeof given === "object" && given.roles?.length ? `It is offered to ${given.roles.map(role => role.replaceAll("_", " ")).join(", ")}, and to nobody else.` : `It is offered to everybody who makes things. Whoever judges the work gets it only when you name them, with the setting skills/${plain}/roles.`,
    worker: from ? "Everything you do not write stays as it is, also after an upgrade." : `Nobody uses it yet. Give it a step of the work with a setting, for example blueprint/build/worker to ${plain}.`,
    runner: from ? "Everything you do not write stays as it is, also after an upgrade." : `Nobody uses it yet. Set workerDefaults.runner to ${plain}, or <project>/runner for one project.`,
  }
  return checkedChange(reading, where, { [path]: text === undefined ? texts[part] : `${text.trimEnd()}\n` }, [`Makes the ${part} "${plain}"${from ? `, which builds on the one of ${from.alias}` : ""}.`, next[part]])
}

// ── Eject ────────────────────────────────────────────────────────────────────

/** Where files name a neighbour. In a tree a plain name means a part of the tree, so these get the name of the import in front. */
const NEIGHBOURS: Record<string, string[]> = { workers: ["extends", "runner", "spawnableBy"], runners: ["extends"], automations: ["extends", "worker", "runner"], scorers: ["extends", "workers", "runner"] }

export async function eject(where: Where, part: string): Promise<Result<Change>> {
  const opened = await open(where)
  if ("ok" in opened) return opened
  const { reading, library, lock } = opened
  if (part === "blueprint") return ejectBlueprint(where, reading, library, lock)
  const [kind = "", ...rest] = part.split("/"), name = rest.at(-1) ?? "", alias = rest.length > 1 ? rest[0]!.replace(/^@/, "") : null
  if (!(kind in NEIGHBOURS) && kind !== "skills") {
    const near = Object.keys(NEIGHBOURS).find(kind => [...library.imports.values()].some(item => item.selected[kind as SharedKind]?.has(part)))
    return no(`"${part}" is not a part that can be copied`, near ? `Did you mean ${near}/${part}?` : "Name one like workers/reviewer, runners/node, skills/handing-over, or blueprint.")
  }
  const holds = (item: Import): boolean => (kind === "skills" ? item.skills.some(skill => skill.path.split("/").at(-1) === name) : item.selected[kind as SharedKind].has(name))
  const found = [...library.imports.values()].filter(item => (!alias || item.alias === alias) && holds(item))
  if (found.length !== 1) return found.length ? no(`${found.map(item => item.alias).join(" and ")} both have ${part}`, `Say which: ${kind}/${found[0]!.alias}/${name}.`) : no(`no import has ${part}`, `There is: ${[...library.imports.values()].flatMap(item => (kind === "skills" ? item.skills.map(skill => skill.path.split("/").at(-1)) : [...item.selected[kind as SharedKind]])).join(", ") || "none"}.`)

  const { alias: from, shelf, entry, skills } = found[0]!, main = kind === "skills" ? `${skills.find(skill => skill.path.split("/").at(-1) === name)!.folder}/SKILL.md` : shelf.path(kind as Kind, name)!
  const folder = main.includes("/", kind.length + 1) ? main.slice(0, main.lastIndexOf("/") + 1) : null, target = kind === "skills" ? `skills/${name}/` : `${kind}/@${from}/`
  const texts: Texts = {}, ejected = [...lock.ejected]
  for (const [path, bytes] of shelf.files) {
    if (path !== main && !(folder && path.startsWith(folder))) continue
    const to = `${target}${path.slice(kind === "skills" ? folder!.length : kind.length + 1)}`, text = textOf(bytes)
    if (reading.files.has(to)) return no("this file is there already", "You have changed this part before. Move the file away, copy the part, and then put back what was yours.", to)
    if (text === null) return no(`${path} is not text`, "This part cannot be copied. Change it with a file that builds on it.")
    texts[to] = path === main && kind !== "skills" ? neighbours(text, kind, from) : text
    ejected.push({ file: to, source: entry.source, from: entry.digest, original: digest(bytes) })
  }
  return checkedChange(reading, where, { ...texts, [LOCK]: lockText({ ...lock, ejected }) }, [`Copies ${part} from ${from}. It is yours then: an upgrade leaves it as it is and shows what changed in the original.`])
}

function neighbours(text: string, kind: string, alias: string): string {
  const head = kind === "runners" ? null : /^---[ \t]*\n([\s\S]*?\n)---[ \t]*(?:\n|$)/.exec(text), yaml = head ? head[1]! : text, value = Bun.YAML.parse(yaml) as Fields
  const renamed = (item: unknown): unknown => (Array.isArray(item) ? item.map(renamed) : typeof item === "string" && !item.includes("/") ? `${alias}/${item}` : item)
  const next = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, NEIGHBOURS[kind]!.includes(key) ? renamed(item) : item]))
  const settings = same(next, value) ? yaml : lines(Object.entries(next).flatMap(([key, item]) => block(key, item)))
  // The place for a project's own words has no use in a text that is the project's own.
  return head ? `---\n${settings}---\n${text.slice(head[0].length).replace(/\n*\{\{\s*additional_instructions\s*\}\}[ \t]*/g, "").trimEnd()}\n` : settings
}

function ejectBlueprint(where: Where, reading: Reading, library: Library, lock: Lock): Result<Change> {
  const main = library.tree.doc("factory", "factory")!, value: Fields = main.value["blueprint"] ?? { extends: [...library.imports.values()].filter(item => item.selected.blueprints.has("way")).map(item => `${item.alias}/way`)[0] }
  if (!value["extends"]) return no("the blueprint is yours already", "All its steps are in factory.yaml.", "factory.yaml")
  const found = library.find("blueprints", value["extends"], { shelf: library.tree, file: main.file, line: null }), expanded = expand(library, value, main, library.tree, ["blueprint"], null)
  if (!found || !expanded) return { ok: false, problems: reading.draft.problems.filter(item => item.level === "error") }

  const texts: Texts = {}
  const scope = (graph: Graph, indent: string): string[] => [
    `${indent}worker: ${refOf(graph.worker?.key ?? "")}`, `${indent}start:`, ...route(graph.start, `${indent}  `), `${indent}stages:`,
    ...[...graph.stages.values()].flatMap(stage => {
      const more = `${indent}    `, file = `stages/${stage.name}.md`
      if (!stage.scope) texts[file] = `${written(stage.prompt)}\n`
      return [
        `${indent}  ${word(stage.name)}:`, ...(stage.label === stage.name ? [] : [`${more}displayName: ${word(stage.label)}`]), ...(stage.description ? [`${more}description: ${word(stage.description)}`] : []),
        ...(stage.scope ? [] : [`${more}worker: ${refOf(stage.worker?.key ?? "")}`]), ...(stage.inputs ? [`${more}inputs: ${word(stage.inputs)}`] : []), ...(stage.outputs ? [`${more}outputs: ${word(stage.outputs)}`] : []),
        ...(stage.scope ? scope(stage.scope, more) : [`${more}prompt: ${flow({ file })}`]),
        ...(stage.gates.size ? [`${more}gates:`, ...[...stage.gates.values()].flatMap(gate => [`${more}  ${word(gate.name)}:`, ...Object.entries({ when: gate.when ?? undefined, prompt: gate.prompt, outputs: gate.outputs }).filter(([, text]) => text !== undefined).map(([key, text]) => `${more}    ${key}: ${JSON.stringify(text)}`)])] : []),
        ...route(stage.to, more), ...(stage.step ? [`${more}x-daychain: { step: ${stage.step} }`] : []),
      ]
    }),
  ]
  const drawn = ["blueprint:", ...scope(expanded.graph, "  ")]
  for (const file of Object.keys(texts)) if (reading.files.has(file)) return no("this file is there already", "Move it out of the way first.", file)
  const old = textOf(reading.files.get("factory.yaml")!)!.split("\n"), place = main.place.parts.get("blueprint")
  if (place) old.splice(place.line - 1, place.end - place.line + 1, ...drawn); else old.splice(old.at(-1) === "" ? old.length - 1 : old.length, 0, ...drawn)
  texts["factory.yaml"] = old.join("\n")
  const ejected = [...lock.ejected, { file: "factory.yaml", source: [...library.imports.values()].find(item => item.shelf === found.shelf)?.entry.source ?? box.source, from: found.shelf.at.digest ?? box.digest, original: digest(found.shelf.files.get(found.doc.file)!) }]
  return checkedChange(reading, where, { ...texts, [LOCK]: lockText({ ...lock, ejected }) }, ["Copies the steps of the work into factory.yaml, and what is said at each step into stages/. They are yours then: an upgrade leaves them as they are.", `Daychain can work by them as long as the steps, the ways between them and the gate "${FIXED.land}" stay. Who does a step, what is said there, and the gates on "agree" and "land" are free.`])
}
const route = (to: { stage: string; when: string | null }[], indent: string): string[] => (to.length === 1 && to[0]!.when === null ? [`${indent}to: ${word(to[0]!.stage)}`] : [`${indent}to:`, ...to.flatMap(edge => [`${indent}  - stage: ${word(edge.stage)}`, ...(edge.when === null ? [] : [`${indent}    when: ${word(edge.when)}`])])])

// ── Imports ──────────────────────────────────────────────────────────────────

export async function addImport(where: Where, alias: string, { source, path, bundles }: { source: string; path: string; bundles: string[] }): Promise<Result<Change>> {
  const opened = await open(where)
  if ("ok" in opened) return opened
  const { reading, library, lock } = opened
  if (!NAME.test(alias) || ["warp", "team"].includes(alias)) return no(`the name ${JSON.stringify(alias)} cannot be used`, 'Use letters, digits, dashes and underscores. The spec keeps "warp" and "team" for others.')
  if (library.tree.has("imports", alias)) return no(`there is an import "${alias}" already`, "Choose another name, or change the file.", library.tree.path("imports", alias)!)
  const named = spell(source, path, library.forges)
  if ("problem" in named) return no(`the source ${named.problem}`, "Write it as github.com:owner/repository@version.")
  try {
    const entry = await getting(reading, alias, named, null), files = reading.state.copy(entry)!, faults: Problem[] = [], shelf = new Shelf(files, { layer: "import", alias, from: `the import "${alias}"`, digest: entry.digest }, item => faults.push(item))
    const offered: Fields = shelf.doc("manifest", "warp-factory-component-exports")?.value["bundles"] ?? {}, kinds = [...SHARED, "skills"] as string[]
    const parts = kinds.flatMap(kind => { const names = kind === "skills" ? shelf.skills.filter(skill => !skill.worker).map(skill => skill.path) : shelf.names(kind as SharedKind); return names.length ? [`${kind}: ${names.join(", ")}`] : [] })
    if (!parts.length) return no(`${named.source}${named.path ? ` (${named.path})` : ""} has no shared parts`, "They have to be in folders such as workers/, runners/ or settings/. Say in which folder of the repository those are.")
    if (!bundles.length) return { ok: true, value: change(reading, where, {}, [`${named.source}${entry.commit ? ` at ${entry.commit.slice(0, 12)}` : ""} has:`, ...Object.entries(offered).map(([name, holds]) => `the bundle ${name} (${Object.entries(holds as Fields).map(([kind, list]) => `${kind}: ${(list as string[]).join(", ")}`).join("; ")})`), ...parts, `Nothing is taken over yet. Name what you want, for example --bundle ${Object.keys(offered)[0] ?? parts[0]!.split(", ")[0]!.replace(": ", "/")}. A single part such as workers/reviewer is named the same way.`]) }
    const single: Record<string, string[]> = {}
    for (const name of bundles.filter(name => name.includes("/"))) { const [kind = "", ...rest] = name.split("/"); if (!kinds.includes(kind)) return no(`"${name}" is not a part`, `Write it like one of these: ${kinds.map(item => `${item}/<name>`).join(", ")}.`); (single[kind] ??= []).push(rest.join("/")) }
    const whole = bundles.filter(name => !name.includes("/")), file = lines([`source: ${word(source.trim())}`, ...(named.path ? [`path: ${word(named.path)}`] : []), ...(whole.length ? [`bundles: ${flow(whole)}`] : []), ...Object.entries(single).map(([kind, include]) => `${kind}: ${flow({ include })}`)])
    const texts = { [`imports/${alias}.yaml`]: file }, next = await settle(reading, changed(reading.files, texts), { ...lock, sources: [...lock.sources, entry] })
    return checkedChange(reading, where, { ...texts, [LOCK]: lockText(next) }, [`Takes over ${bundles.join(", ")} from ${named.source}${entry.commit ? ` at ${entry.commit.slice(0, 12)}` : ""}. Its parts are named ${alias}/<name>.`, ...(shelf.names("settings").length ? [`To use its settings, add ${shelf.names("settings").map(name => `${alias}/${name}`).join(" or ")} to extends in factory.yaml.`] : [])])
  } catch (error) { return caught(error) }
}

export async function removeImport(where: Where, alias: string): Promise<Result<Change>> {
  const opened = await open(where)
  if ("ok" in opened) return opened
  const { reading, library, lock } = opened, file = library.tree.path("imports", alias)
  if (!file) return no(`there is no import "${alias}"`, `Imports here: ${library.tree.names("imports").join(", ") || "none"}.`)
  const files = changed(reading.files, { [file]: null }), draft = imagine(reading, files), sources = lock.sources.filter(item => item.alias !== alias && (item.alias !== null || !draft.library || [...draft.library.used].some(used => same(used, item))))
  const result = checkedChange(reading, where, { [file]: null, [LOCK]: lockText({ ...lock, sources }) }, [`Removes "${alias}" from this factory. Its copy stays on this machine.`])
  if (result.ok) return result
  const using = result.problems.filter(item => item.what === `there is no import "${alias}"`).map(item => `${item.file}:${item.line}`)
  if (!using.length) return result
  return no(`"${alias}" is still used`, isBox(library.imports.get(alias)!.entry) ? "This factory is built on it, so it has to stay." : `Take it out first in ${using.join(", ")}.`)
}

export async function updateImports(where: Where, alias: string | null): Promise<Result<Change>> {
  const opened = await open(where)
  if ("ok" in opened) return opened
  const { reading, library, lock } = opened
  if (alias !== null && !library.tree.has("imports", alias)) return no(`there is no import "${alias}"`, `Imports here: ${library.tree.names("imports").join(", ") || "none"}.`)
  try {
    if (library.missing.some(item => item.entry)) {
      const notes: string[] = [], next = await settle(reading, reading.files, lock, notes)
      return { ok: true, value: change(reading, where, { [LOCK]: lockText(next) }, ["This machine now has exactly the versions that are written down. Nothing has moved.", ...notes]) }
    }
    const moves = (item: LockedSource): boolean => !isBox(item) && (alias === null || item.alias === alias), next = await settle(reading, reading.files, { ...lock, sources: lock.sources.filter(item => !moves(item)) })
    const says = next.sources.flatMap(entry => {
      const old = lock.sources.find(item => item.alias === entry.alias && item.source === entry.source && item.path === entry.path)
      if (old && old.digest === entry.digest) return []
      const name = entry.alias ?? entry.source, to = entry.commit?.slice(0, 12) ?? entry.digest.slice(7, 19)
      return old ? [`${name} moves from ${old.commit?.slice(0, 12) ?? old.digest.slice(7, 19)} to ${to}.`, ...differences(reading.state.copy(old), reading.state.copy(entry)!)] : [`${name} is now fixed at ${to}.`]
    })
    const settled = same(next, lock) || !says.length
    return checkedChange(reading, where, settled ? {} : { [LOCK]: lockText(next) }, settled ? upToDate(lock, alias, library) : says)
  } catch (error) { return caught(error) }
}

function upToDate(lock: Lock, alias: string | null, library: Library): string[] {
  const item = lock.sources.find(item => item.alias === alias && alias !== null)
  if (!item) return ["Everything is up to date. The parts of Daychain itself move with daychain upgrade."]
  if (isBox(item)) return [`${alias} moves with daychain upgrade.`]
  return [`${alias} is up to date: it has ${item.ref ? `what "${item.ref}" holds now` : "the newest version"}. For another version, change source in ${library.tree.path("imports", alias!)} and run this again.`]
}

/** What becomes different in a shared source, line by line. What counts for a yes is asked for afterwards, in full. */
function differences(before: Files | null, after: Files): string[] {
  if (!before) return ["The earlier copy is not on this machine, so the difference cannot be shown."]
  const says = [...new Set([...before.keys(), ...after.keys()])].sort().flatMap(path => {
    const [old, now] = [before, after].map(files => files.has(path) ? textOf(files.get(path)!) ?? digest(files.get(path)!) : null) as [string | null, string | null]
    return old === now ? [] : [`${path}${old === null ? " (new)" : now === null ? " (gone)" : ""}`, ...(now === null ? [] : changes(old ?? "", now, "").map(line => `  ${line}`))]
  })
  return says.length > MOST_LINES ? [...says.slice(0, MOST_LINES), `and ${says.length - MOST_LINES} lines more.`] : says.length ? says : ["Its files are the same."]
}

/** Locks what is not locked yet and gets what this machine lacks, also for the sources that a shared source names. */
async function settle(reading: Reading, files: Files, lock: Lock, notes: string[] = []): Promise<Lock> {
  let now: Lock = { ...lock, sources: [...lock.sources] }
  for (let round = 0; round < 20; round++) {
    const { library } = imagine(reading, changed(files, { [LOCK]: lockText(now) })), missing = library?.missing ?? []
    if (!missing.length) return { ...now, sources: now.sources.filter(item => item.alias !== null || !library || [...library.used].some(own => same(own, item))).sort((a, b) => ((a.alias ?? `~${a.source}`) < (b.alias ?? `~${b.source}`) ? -1 : 1)) }
    for (const { alias, named, entry } of missing) {
      const got = await getting(reading, alias, named, entry, notes)
      if (!now.sources.some(item => same(item, got))) now = { ...now, sources: [...now.sources, got] }
    }
  }
  throw new FetchFault("the shared sources name each other without an end", "One of them has to stand by itself.")
}

/** One source, kept on this machine. A locked one has to be exactly what the lock file says. */
async function getting({ state, machine, site }: Reading, alias: string | null, named: Named, entry: LockedSource | null, notes: string[] = []): Promise<LockedSource> {
  if (isBox(named)) {
    if (!entry && named.ref === box.ref) return { ...box, alias }
    throw new FetchFault(`the factory in the box of Daychain ${named.ref?.replace(/^v/, "") ?? "without a version"} is not on this machine`, `Run daychain upgrade to use the one of ${version}. It first shows what changes.`)
  }
  const { files, commit, now } = await fetchSource(named, machine.places, entry?.commit ?? null, site.root)
  const got: LockedSource = { alias, source: named.source, path: named.path, ref: named.ref, commit, digest: state.store(files, { source: named.source, path: named.path, commit }) }
  if (entry && got.digest !== entry.digest) throw new FetchFault(`${named.source} is not what is written down in ${LOCK}`, commit === null ? "It is read from a folder without git, and that folder has changed. Remove its entry from the lock file and run this again to take over the change." : "The same commit gave other files. Do not use it before somebody has looked at the source.")
  if (now !== undefined) {
    const own = commit!.slice(0, 12), name = named.ref ? `"${named.ref}"` : "The newest version"
    notes.push(`${alias ?? named.source} stays at ${own}, as it is written down. ${name} ${now ? `is ${now.slice(0, 12)} now` : "is no longer there"}, and nothing here shows that ${own} was ever published under that name. Look at it before you agree${now && alias ? `, or run daychain import:update ${alias} to move to ${now.slice(0, 12)}` : ""}.`)
  }
  return got
}
function caught(error: unknown): { ok: false; problems: Problem[] } {
  if (error instanceof FetchFault) return { ok: false, problems: [error.problem] }
  if (error instanceof FilesFault) return no(`${error.file ?? "the shared source"} ${error.message}`, `${error.fix}.`)
  throw error
}

// ── Upgrade ──────────────────────────────────────────────────────────────────

export async function upgrade(where: Where): Promise<Result<Upgrade>> {
  const opened = await open(where)
  if ("ok" in opened) return opened
  const { reading, library, lock } = opened, { state, resolution, draft } = reading, texts: Texts = {}
  for (const alias of library.tree.names("imports")) {
    const doc = library.tree.doc("imports", alias), named = doc && spell(doc.value["source"], doc.value["path"], library.forges)
    if (!named || "problem" in named || !isBox(named) || named.ref === box.ref) continue
    const at = doc.place.parts.get("source")!, text = textOf(reading.files.get(doc.file)!)!.split("\n"), own = doc.value["source"]
    const next = typeof own === "string" ? `source: ${word(`${own.split("@")[0]!.trim()}@${box.ref}`)}` : `source: ${flow({ ...own, ref: box.ref })}`
    text.splice(at.line - 1, at.end - at.line + 1, next)
    texts[doc.file] = text.join("\n")
  }
  // A shared source can build on an older box. That one stays for it, and goes when nobody uses it any more.
  const sources = lock.sources.flatMap(item => (isBox(item) && item.alias !== null && !same(item, { ...box, alias: item.alias }) ? [{ ...box, alias: item.alias }, { ...item, alias: null }] : [item]))
  const uses = imagine(reading, changed(reading.files, { ...texts, [LOCK]: lockText({ ...lock, daychain: version, sources }) })).library!, next: Lock = { ...lock, daychain: version, sources: sources.filter(item => item.alias !== null || [...uses.used].some(used => same(used, item))) }
  if (!same(next, lock) || !library.lock) texts[LOCK] = lockText(next)
  const after = imagine(reading, changed(reading.files, texts)), wrong = after.problems.filter(item => item.level === "error")
  if (wrong.length) return { ok: false, problems: wrong }

  const before: Pick<Setting, "key" | "value">[] = draft.settings.length ? draft.settings : resolution.approval?.values.map(({ key, project, value }) => ({ key: project ? `${project}/${key}` : key, value })) ?? []
  // Another box is what an upgrade is, so that is not a difference in itself.
  const differences = before.length ? differing(before, after.settings).filter(({ key }) => key !== "sources") : []
  const ejected = lock.ejected.filter(item => item.source === box.source).flatMap(({ file, from, original }) => {
    const copy = state.copy({ ...box, digest: from }), path = copy && [...copy].find(([, bytes]) => digest(bytes) === original)?.[0], fresh = path && boxFiles.get(path)
    return copy && path && fresh && digest(fresh) !== original ? [{ file, says: changes(textOf(copy.get(path)!), textOf(fresh), "") }] : []
  })
  const made = change(reading, where, texts, Object.keys(texts).length ? [`Moves this factory to Daychain ${version}.${differences.length ? "" : " Nothing in it becomes different."}`] : [])
  return { ok: true, value: { from: lock.daychain, to: version, differences, ejected, change: made } }
}
