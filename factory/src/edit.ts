// Changes and takes away parts that the factory has of its own, one by one, so that
// the app and an outside agent can do what a person does with an editor. A part of
// an import is not touched: make() adds to it and eject() copies it first.

import { nameProblem } from "../../engine/src/git/names"
import type { Result, Tried, Where } from "./contract"
import { textOf } from "./files"
import type { Library } from "./library"
import { type Reading, read } from "./read"
import { lockText } from "./setup"
import { distance, type Kind, LOCK, oneOf, SHAPES, type SharedKind } from "./shelf"
import { block, quote } from "./text"
import { no, type Texts, tried } from "./tried"
import { readYaml, YamlFault } from "./yaml"

const MAIN = "factory.yaml"
type Own = { /** In words: 'the worker "coder"'. */ says: string; /** The one that edit() writes. */ main: string; files: string[]; /** The import whose part comes back when this one goes. */ alias: string | null }
type No = { ok: false; problems: Tried["problems"] }

/** Everything that a factory can have of its own, under the name of its folder, or of its file without the ending. */
function ownParts({ files }: Reading): Map<string, Own> {
  const parts = new Map<string, Own>(), all = [...files.keys()].sort()
  for (const main of all) {
    const folder = /\/(SKILL|worker|automation|scorer)\.md$|\/suite\.yaml$/.test(main) ? main.slice(0, main.lastIndexOf("/")) : null, key = folder ?? main.replace(/\.(ya?ml|md)$/, "")
    const [kind, { tree }] = (Object.entries(SHAPES) as [Kind, (typeof SHAPES)[Kind]][]).find(([kind, shape]) => kind !== "factory" && shape.tree?.test(main)) ?? [null, { tree: null }]
    const one = kind ? oneOf(kind) : main.endsWith("/SKILL.md") ? "skill" : /^requests\/[^/]+\.md$/.test(main) ? "saved request" : null
    if (one) parts.set(key, { says: `the ${one} "${tree?.exec(main)?.slice(1).join("/") ?? key.split("/").at(-1)}"`, main, files: folder ? all.filter(path => path.startsWith(`${folder}/`)) : [main], alias: /^\w+\/@([^/]+)\//.exec(main)?.[1] ?? null })
  }
  return parts
}

/** The part or the single file that is meant, or a way to it. */
function find(reading: Reading, part: string, does: string): Own | No {
  const { files, draft } = reading, wanted = part.replace(/^\.daychain\//, ""), parts = ownParts(reading)
  if (wanted === LOCK) return no(`${LOCK} cannot be ${does}`, "Daychain writes this file itself, with import:update and upgrade.")
  if (wanted === "factory" || wanted === MAIN) return { says: "the main file of the factory", main: MAIN, files: [MAIN], alias: null }
  const [kind = "", ...rest] = wanted.split("/"), name = rest.join("/"), own = parts.get(wanted) ?? parts.get(`${kind}/@${name}`) ?? [...parts].find(([key]) => rest.length === 1 && key.startsWith(`${kind}/@`) && key.endsWith(`/${name}`))?.[1]
  if (own) return own
  if (files.has(wanted)) return [...parts.values()].find(item => item.main === wanted) ?? { says: wanted, main: wanted, files: [wanted], alias: null }
  const wrong = nameProblem(wanted)
  if (wrong) return no(wrong, "Give the name of a part, or of a file in the folder of the factory.")
  // A file beside others of a part, such as an example of a skill.
  const holder = [...parts.values()].find(item => item.files.length && /\.md$/.test(item.main) && wanted.startsWith(`${item.main.slice(0, item.main.lastIndexOf("/"))}/`))
  if (holder || /^stages\/[^/]+\.md$/.test(wanted)) return { says: wanted, main: wanted, files: [], alias: null }
  const shared = draft.library && inImport(draft.library, kind, name)
  if (shared) return no(`${wanted} belongs to "${shared}", and this factory has none of its own`, kind === "skills" ? `Copy it first with daychain eject ${wanted}.` : `Add to it with daychain make:${oneOf(kind as Kind)} ${name}, or copy it with daychain eject ${wanted}.`)
  const near = [...parts.keys()].filter(key => distance(key, wanted) <= 2)
  return no(`this factory has no ${quote(wanted)} of its own`, near.length ? `Did you mean ${near.join(" or ")}?` : `It has: ${[...parts.keys()].join(", ") || "only its main file"}. A new one is made with daychain make:worker, make:skill or make:runner.`)
}
function inImport(library: Library, kind: string, name: string): string | null {
  const [plain, alias] = [name.split("/").at(-1)!, /^@?([^/]+)\//.exec(name)?.[1]]
  return [...library.imports.values()].find(item => (!alias || item.alias === alias) && (kind === "skills" ? item.skills.some(skill => skill.path.split("/").at(-1) === plain) : item.selected[kind as SharedKind]?.has(plain)))?.alias ?? null
}

/** Reads what is there, also when something is wrong with it: this is how it is put right. */
async function reach(where: Where): Promise<Reading | No> {
  const reading = await read(where), { files, draft } = reading
  if (!files.has(MAIN)) return { ok: false, problems: draft.problems.filter(item => item.level === "error").slice(0, 1) }
  const newer = draft.problems.find(item => item.level === "refused" && item.file === LOCK)
  return newer ? { ok: false, problems: [newer] } : reading
}

/** For whoever changes a part: what is read here and written back with edit() is the same file. */
export async function mine(where: Where, part: string): Promise<{ file: string; text: string } | null> {
  const reading = await reach(where)
  if ("ok" in reading) return null
  if (part === "blueprint") {
    const place = reading.draft.library?.tree.doc("factory", "factory")?.place.parts.get("blueprint")
    return place ? { file: MAIN, text: `${textOf(reading.files.get(MAIN)!)!.split("\n").slice(place.line - 1, place.end).join("\n").trimEnd()}\n` } : null
  }
  const own = find(reading, part, "read"), bytes = "ok" in own ? null : reading.files.get(own.main), text = bytes && textOf(bytes)
  return "ok" in own || typeof text !== "string" ? null : { file: own.main, text }
}

/** Every part that this factory has of its own, also one that nobody uses yet. */
export async function owned(where: Where): Promise<{ kind: string; name: string; file: string; text: string }[]> {
  const reading = await reach(where)
  if ("ok" in reading) return []
  return [...ownParts(reading)].flatMap(([key, { main }]) => { const text = textOf(reading.files.get(main)!), [folder = "", ...name] = key.split("/"); return typeof text === "string" ? [{ kind: folder.replace(/s$/, ""), name: name.join("/"), file: main, text }] : [] })
}

export async function edit(where: Where, part: string, text: string): Promise<Result<Tried>> {
  const reading = await reach(where)
  if ("ok" in reading) return reading
  if (part === "blueprint") return steps(reading, where, text)
  const own = find(reading, part, "changed")
  if ("ok" in own) return own
  const fresh = text.endsWith("\n") || text === "" ? text : `${text}\n`, now = reading.files.get(own.main)
  return tried(reading, where, { [own.main]: fresh }, [now && textOf(now) === fresh ? `Changes nothing: ${own.says} says this already.` : `${now ? "Changes" : "Adds"} ${own.says}.`])
}

export async function remove(where: Where, part: string): Promise<Result<Tried>> {
  const reading = await reach(where)
  if ("ok" in reading) return reading
  if (part === "blueprint") return steps(reading, where, null)
  const own = find(reading, part, "taken away")
  if ("ok" in own) return own
  if (own.main === MAIN) return no("the main file cannot be taken away", "Without it there is no factory. Change it instead.", MAIN)
  if (!own.files.length) return no(`there is no ${own.main}`, "There is nothing to take away.")
  const gone = Object.fromEntries(own.files.map(path => [path, null])), { library } = reading.draft, lock = library?.lock, back = own.alias && library?.imports.has(own.alias) ? own.alias : null
  // A copy that is gone is no copy of anything.
  const texts: Texts = { ...gone, ...(lock?.ejected.some(item => item.file in gone) ? { [LOCK]: lockText({ ...lock, ejected: lock.ejected.filter(item => !(item.file in gone)) }) } : {}) }
  const made = tried(reading, where, texts, [`Takes ${own.says} away.`, ...(own.files.length > 1 ? [`Its other files go with it: ${own.files.filter(path => path !== own.main).join(", ")}.`] : []), ...(back ? [`The one of "${back}" counts again.`] : []), "It stays in the history of the repository, if it was put there."])
  if (made.ok) return made
  // What is wrong then stands where it is still used.
  const using = made.problems.filter(item => item.level === "error" && item.file).map(item => `${item.file}${item.line ? `:${item.line}` : ""}`)
  return using.length ? { ok: false, problems: [...no(`${own.says} is still used`, `Take it out first in ${[...new Set(using)].join(", ")}.`).problems, ...made.problems] } : made
}

/** The steps of the work stand in the main file. Taken away, those of the box count again. */
function steps(reading: Reading, where: Where, text: string | null): Result<Tried> {
  const { library } = reading.draft, main = library?.tree.doc("factory", "factory"), way = library && [...library.imports.values()].find(item => item.selected.blueprints.has("way"))
  if (!main) return { ok: false, problems: reading.draft.problems.filter(item => item.level === "error") }
  const now = main.value["blueprint"], place = main.place.parts.get("blueprint"), old = textOf(reading.files.get(MAIN)!)!.split("\n")
  let fresh: string[]
  if (text === null) {
    if (!now || now["extends"]) return no("the steps of the work are not your own", "They come from a shared part, and there is nothing to take away.", MAIN)
    if (!way) return no("no import has steps to go back to", "Without steps there is no work. Change them instead.", MAIN)
    fresh = block("blueprint", { extends: `${way.alias}/way` })
  } else {
    // With its name in front, as it stands in the file, or what is under that name.
    let whole: boolean
    try { const { value } = readYaml(text); whole = typeof value === "object" && value !== null && "blueprint" in value && Object.keys(value).length === 1 } catch (error) {
      if (!(error instanceof YamlFault)) throw error
      return no(`the text ${error.message}`, `Correct line ${error.line ?? 1} of it.`)
    }
    const lines = text.replace(/\s+$/, "").split("\n")
    fresh = whole ? lines : ["blueprint:", ...lines.map(line => (line ? `  ${line}` : ""))]
  }
  const next = place ? [...old.slice(0, place.line - 1), ...fresh, ...old.slice(place.end)] : [...old.slice(0, old.at(-1) === "" ? -1 : undefined), ...fresh, ""]
  const files = text === null ? [...JSON.stringify(now).matchAll(/"file":"(stages\/[^"]+)"/g)].map(found => found[1]!).filter(path => reading.files.has(path)) : [], { lock } = library!
  const texts: Texts = { [MAIN]: next.join("\n"), ...Object.fromEntries(files.map(path => [path, null])), ...(text === null && lock?.ejected.some(item => item.file === MAIN) ? { [LOCK]: lockText({ ...lock, ejected: lock.ejected.filter(item => item.file !== MAIN) }) } : {}) }
  return tried(reading, where, texts, text === null ? [`Takes your own steps away. Those of "${way!.alias}" count again, with its people at every step.`, ...(files.length ? [`Their texts go with them: ${files.join(", ")}.`] : [])] : ["Changes the steps of the work."])
}
