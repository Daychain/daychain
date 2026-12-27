// From an offer to a change of the factory's files, and later to its updates. The
// words of others are copied into the tree, with where they are from in their
// header. So everybody can read them in the repository, an outage or a new version
// of the source changes nothing, and a person may change them.

import type { Change, Choose, Difference, Offer, Part, Problem, Result, Role, Where } from "../contract"
import { addImport } from "../../factory/src/index"
import { textOf } from "../../factory/src/files"
import { changes } from "../../factory/src/guard"
import type { Reading } from "../../factory/src/read"
import { placeOf } from "./address"
import { type About, fault, look, online } from "./look"
import { keptOf, readWritten, renamed, type SkillPart, workerText, type Written } from "./skill"
import { only } from "./mind"
import { count, few, quote, slug } from "./text"
import { imagine, no, openTree, type Texts } from "./tree"

const keyOf = (part: Part): string => `${part.kind}/${part.name}`

export async function add(where: Where, offer: Offer, { parts: wanted, names = {}, roles = {} }: Choose): Promise<Result<Change>> {
  const parts: Part[] = []
  for (const name of new Set(wanted)) {
    const found = offer.parts.filter(part => keyOf(part) === name || part.name === name)
    if (!found.length) return no(`there is no part "${name}" in ${offer.title}`, `It has: ${few(offer.parts.map(keyOf), 20) || "nothing that a factory can take over"}.`)
    if (found.length > 1) return no(`${offer.title} has several parts called "${name}"`, `Say which one: ${found.map(keyOf).join(" or ")}.`)
    parts.push(found[0]!)
  }
  if (!parts.length) return no("nothing was chosen", `Choose from: ${few(offer.parts.map(keyOf), 20)}.`)
  const connector = parts.find(part => part.kind === "connector")
  if (connector) return no(`"${connector.name}" is a connector, and nobody has asked it yet what it can do`, "Try it first. Then you see what agents could do with it, and add it from there.")
  const shared = parts.filter(part => part.kind === "shared")
  if (shared.length) {
    if (shared.length < parts.length) return no("shared parts are added on their own", "Add them first, and the others after that.")
    const { source, path, ref, commit } = offer.source, alias = slug(names[shared[0]!.name] ?? offer.title).slice(0, 40) || "shared"
    return addImport(where, alias, { source: `${source}${commit ?? ref ? `@${commit ?? ref}` : ""}`, path, bundles: shared.flatMap(part => part.bundles) })
  }

  const opened = await openTree(where)
  if (!opened.ok) return opened
  const { reading } = opened, texts: Texts = {}, says: string[] = [], from = `${offer.source.source}${offer.source.commit ? ` at ${offer.source.commit.slice(0, 12)}` : ""}`
  for (const part of parts) {
    const name = names[keyOf(part)] ?? names[part.name] ?? part.name
    if (slug(name) !== name) return no(`the name ${JSON.stringify(name)} cannot be used`, "Use small letters, digits and single dashes.")
    if (part.kind === "worker") {
      const file = `workers/${name}/worker.md`
      if (reading.files.has(file) || texts[file]) return no(`there is a worker "${name}" already`, "Give the new one another name.", file)
      texts[file] = workerText({ ...part, name }, offer)
      says.push(`Adds the worker "${name}" from ${from}. Nobody uses it yet: give it a step in the blueprint, and a model.`)
    } else if (part.kind === "skill") {
      const own = `skills/${name}/`, now = [...reading.files.keys()].filter(path => path.startsWith(own)), twin = holder(reading, name), known = here(reading, name)
      if (texts[`${own}SKILL.md`]) return no(`two of these parts are called "${name}"`, "Give one of them another name.")
      if (twin && !now.length) return no(`there is a skill "${name}" already, in ${twin}`, "Give the new one another name.")
      if (now.length && !(known && sameOrigin(known.written, part))) return no(`there is a skill "${name}" already, and it is from somewhere else`, "Give the new one another name, or take the other one out first.", `${own}SKILL.md`)
      if (known?.changed) return no(`somebody has changed "${name}" here since it came in`, "Yours stays as it is. To see the new one beside it, add it under another name.", `${own}SKILL.md`)
      // Who gets it is a person's choice. A new state of the words does not change that.
      // A header that names nobody means those who make things, and so does part.roles.
      const some = (all: Role[] | undefined): Role[] | null => (all?.length ? all : null), had = some(known?.written.roles), next = renamed(part, name, some(roles[keyOf(part)] ?? roles[part.name]) ?? had ?? part.roles), same = had !== null && [...had].sort().join() === [...next.roles].sort().join()
      for (const path of now) texts[path] = null
      for (const file of next.files) texts[`${own}${file.path}`] = file.text
      const whom = (all: readonly Role[]): string => all.map(spoken).join(", ")
      says.push(`${now.length ? `Brings the skill "${name}" to what it says now in ${from}.` : `Adds the skill "${name}" from ${from}.`} ${same ? `It stays with: ${whom(next.roles)}.` : `It is offered to ${whom(next.roles)}.${had ? ` Before: ${whom(had)}.` : ""}`}`)
    }
  }
  const made = imagine(reading, where, texts, says)
  return made.ok ? { ok: true, value: made.value.change } : made
}
const spoken = (role: Role): string => role.replace("_", " ")

/** Where a skill of this name is, when it does not lie in skills/<name>. */
function holder(reading: Reading, name: string): string | null {
  for (const path of reading.files.keys()) if (path.endsWith(`/${name}/SKILL.md`) && path !== `skills/${name}/SKILL.md` && path.startsWith("skills/")) return path
  for (const { alias, skills } of reading.draft.library?.imports.values() ?? []) if (skills.some(skill => skill.path.split("/").at(-1) === name)) return `the import "${alias}"`
  return null
}

type Here = { name: string; written: Written & { kept: string }; files: SkillPart["files"]; /** A person has changed it since it came in. */ changed: boolean }
/** A skill in the tree that came in this way. Null when there is none, or when somebody here wrote it. */
export function here(reading: Pick<Reading, "files">, name: string): Here | null {
  const own = `skills/${name}/`, main = reading.files.get(`${own}SKILL.md`), text = main && textOf(main), written = text ? readWritten(text) : null
  if (!written) return null
  const files = [...reading.files].flatMap(([path, bytes]) => (path.startsWith(own) && path !== `${own}SKILL.md` ? [{ path: path.slice(own.length), text: textOf(bytes) ?? "" }] : []))
  return { name, written, files, changed: keptOf(written.description, written.body, files) !== written.kept }
}
function sameOrigin({ from }: Written, part: SkillPart): boolean {
  const other = readWritten(part.files[0]!.text)?.from
  return other?.source === from.source && other.path === from.path && other.part === from.part
}

// ── Updates ──────────────────────────────────────────────────────────────────

export async function updates(where: Where, about: About = {}): Promise<{ offers: Offer[]; problems: Problem[] }> {
  const opened = await openTree(where)
  if (!opened.ok) return { offers: [], problems: opened.problems }
  const { reading } = opened, bySource = new Map<string, Here[]>(), offers: Offer[] = [], problems: Problem[] = [], means = about.means ?? online
  for (const path of reading.files.keys()) {
    const name = /^skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1], known = name ? here(reading, name) : null
    if (known) { const { source, path, ref } = known.written.from, key = JSON.stringify([source, path, ref]); bySource.set(key, [...(bySource.get(key) ?? []), known]) }
  }
  for (const all of bySource.values()) {
    const { source, path, ref } = all[0]!.written.from, place = placeOf({ address: source, path, ref })
    try {
      // Asking for one name is cheap. Only what has moved is fetched.
      if (!("what" in place) && place.kind === "git") { const newest = await means.newest({ url: place.url, ref }); if (all.every(item => item.written.from.commit === newest)) continue }
    } catch (error) { problems.push(...fault(error).problems.map(item => ({ ...item, what: `${source}: ${item.what}` }))); continue }
    const got = await look({ address: source, path, ref }, where, about)
    if (!got.ok) { problems.push(...got.problems.map(item => ({ ...item, what: `${source}: ${item.what}` }))); continue }
    const offer = await compared(got.value, all, where, about)
    if (!offer.differences?.length) continue
    offers.push(offer)
    if ("what" in place || place.kind !== "git" || !offer.source.commit) continue
    // A name can go to somebody else, who then puts another history in its place.
    const follows: (boolean | null)[] = []
    for (const older of new Set(all.flatMap(item => item.written.from.commit ?? []))) follows.push(older === offer.source.commit || await means.follows({ url: place.url, older, newer: offer.source.commit }))
    if (follows.includes(false)) offer.mind.unshift(`The history of ${source} was replaced since this came in. It may have another owner now. Look at it as if you saw it for the first time.`)
    else if (follows.includes(null)) offer.mind.unshift(`Whether the new state builds on the one you have could not be checked. If ${source} has another owner now, nobody here knows.`)
  }
  return { offers, problems }
}

/** The offer again, with only the parts that are used here and different now, under the names and for the roles they have here. */
async function compared(offer: Offer, all: Here[], where: Where, about: About): Promise<Offer> {
  const parts: Part[] = [], differences: Difference[] = [], mind: string[] = []
  for (const { name, written, files, changed } of all) {
    const now = offer.parts.find((part): part is SkillPart => part.kind === "skill" && sameOrigin(written, part))
    if (!now) { differences.push({ tool: name, what: "gone", says: [`It is not in ${quote(written.from.source)} any more, or cannot be taken over now. Yours stays as it is.`] }); continue }
    const next = readWritten(now.files[0]!.text)!
    if (next.kept === written.kept) continue
    let before: { written: Pick<Written, "description" | "body">; files: SkillPart["files"] } = { written, files }
    if (changed) {
      mind.push(`Somebody has changed ${quote(name)} here. It stays as it is. What you see is what its source changed.`)
      const old = written.from.commit ? await look({ address: written.from.source, path: written.from.path, ref: written.from.ref }, where, { ...about, commit: written.from.commit }) : null, part = old?.ok ? old.value.parts.find((item): item is SkillPart => item.kind === "skill" && sameOrigin(written, item)) : null
      if (part) before = { written: readWritten(part.files[0]!.text)!, files: part.files.slice(1) }
    } else parts.push(renamed(now, name, written.roles))
    differences.push({ tool: name, what: "changed", says: lines(before, { written: next, files: now.files.slice(1) }) })
  }
  const others = offer.parts.filter(part => part.kind === "skill" && !all.some(({ written }) => sameOrigin(written, part))).length
  if (others) mind.push(`${count(others, "other skill")} of this source ${others === 1 ? "is" : "are"} not in this factory. Look at it again to see them.`)
  return { ...offer, parts, differences, mind: [...only(offer, parts).mind.filter(line => !line.startsWith("This factory has")), ...mind], holds: [], left: [], secrets: [], reaches: [], runs: [], fits: "whole" }
}
/** How much is different in our own words, and then every line of it: first what comes in, because agents will read that. Nothing is cut. */
function lines(before: { written: Pick<Written, "description" | "body">; files: SkillPart["files"] }, after: typeof before): string[] {
  const files = [...new Set([...before.files, ...after.files].map(file => file.path))].sort().map(path => ({ path, was: before.files.find(file => file.path === path)?.text ?? null, is: after.files.find(file => file.path === path)?.text ?? null })).filter(({ was, is }) => was !== is)
  const texts = [{ path: "description", was: before.written.description, is: after.written.description }, { path: "SKILL.md", was: before.written.body, is: after.written.body }, ...files]
  const says = [...changes(before.written.description, after.written.description, "description"), ...changes(before.written.body, after.written.body, "SKILL.md")]
  for (const { path, was, is } of files) says.push(...(is === null ? [`takes out ${quote(path)}`] : changes(was ?? "", is, path)))
  const gone = (line: string): boolean => /^(takes out |[^"]{0,300}: takes out )/.test(line), [more, less] = [texts.reduce((sum, { was, is }) => sum + extra(was, is), 0), texts.reduce((sum, { was, is }) => sum + extra(is, was), 0)]
  const much = [...(more ? [`${count(more, "line")} ${more === 1 ? "is" : "are"} new`] : []), ...(less ? [`${more ? less : count(less, "line")} ${less === 1 ? "is" : "are"} gone`] : [])].join(" and ")
  return [`${much || "The same lines stand in another order, or only empty ones are different"}.`, ...says.filter(line => !gone(line)), ...says.filter(gone)]
}
/** How many lines the second text has that the first one does not have, or not as often. */
function extra(first: string | null, second: string | null): number {
  const had = new Map<string, number>()
  for (const line of first?.split("\n") ?? []) had.set(line, (had.get(line) ?? 0) + 1)
  return (second?.split("\n") ?? []).filter(line => { const left = had.get(line) ?? 0; had.set(line, left - 1); return line.trim() !== "" && left <= 0 }).length
}

// ── Out again ────────────────────────────────────────────────────────────────

export async function removePart(where: Where, part: string | readonly string[]): Promise<Result<Change>> {
  const opened = await openTree(where)
  if (!opened.ok) return opened
  const { reading } = opened, files: string[] = [], says: string[] = []
  for (const one of typeof part === "string" ? [part] : part) {
    const [, kind, name] = /^(skill|worker)s?\/([\w-]+)$/.exec(one) ?? [], own = `${kind}s/${name}/`, found = [...reading.files.keys()].filter(path => path.startsWith(own))
    if (!kind || !found.length) { const all = [...new Set([...reading.files.keys()].flatMap(path => { const found = /^(skill|worker)s\/([^/@]+)\//.exec(path); return found ? [`${found[1]}/${found[2]}`] : [] }))]; return no(`there is no part "${one}" in this factory's own files`, all.length ? `It has: ${few(all, 30)}. What comes from an import goes out with that import.` : "All its parts come from imports.") }
    files.push(...found)
    says.push(`Takes the ${kind} "${name}" out of this factory. It stays in the history of the repository.`)
  }
  const made = imagine(reading, where, Object.fromEntries(files.map(path => [path, null])), says)
  return made.ok ? { ok: true, value: made.value.change } : made
}

