// Looks at something from elsewhere and says what a factory could do with it. It is
// fetched at one exact commit, read as data, and nothing of it is run. Nothing is
// written into the factory either: that is add().

import { existsSync } from "node:fs"
import type { LockedSource, Offer, Part, Problem, Result, Source, Where } from "../contract"
import type { SecretName } from "../../vault/contract"
import { type Files, folderDigest, textOf } from "../../factory/src/files"
import { read } from "../../factory/src/read"
import { atMost, plainSend } from "../src/connect/send"
import { Trouble } from "../src/connect/trouble"
import { type Fault, type Place, placeOf } from "./address"
import { type Fetched, fetchCommit, followsCommit, type Git, newestCommit, readLocal, SourceFault } from "./fetch"
import { layoutOf } from "./formats"
import { type Licence, licenceIn, licenceNamed, NO_LICENCE } from "./licence"
import { warnings } from "./mind"
import { connectorOf } from "./servers"
import { type Around, behindOf, type From, OWN_FOLDERS, skillFrom, skillFromCommand, workerFrom } from "./skill"
import { count, few, headOf, isMap, lastOf, quote, slug, textField } from "./text"
import { no } from "./tree"
import { oneLine } from "../../engine/src/text"

/** What look() needs from outside. The tests put their own in. */
export type Means = {
  fetch(git: Git): Promise<Fetched>
  /** The commit that a branch or a tag is at now. */
  newest(git: Pick<Git, "url" | "ref">): Promise<string>
  /** Whether the newer state builds on the older one. Null when that could not be found out. */
  follows(git: { url: string; older: string; newer: string }): Promise<boolean | null>
  /** The public record of one package. */
  json(url: string): Promise<unknown>
}
export const online: Means = {
  fetch: fetchCommit,
  newest: newestCommit,
  follows: followsCommit,
  async json(url) {
    const answer = await plainSend([new URL(REGISTRY).hostname])(new Request(url, { signal: AbortSignal.timeout(20_000), headers: { accept: "application/json", "user-agent": "daychain" } }))
    if (answer.status === 404) throw new SourceFault("there is no package of this name", "Look at the spelling.")
    if (answer.status !== 200) throw new SourceFault(`the list of packages answered ${answer.status}`, "Try again in a moment.")
    return atMost(answer, 4 * 1024 * 1024, () => new SourceFault("the record of this package is too long", "Give the address of its repository.")).json()
  },
}

export type About = { /** Names in the vault, so that the card can say which keys are there already. */ secrets?: readonly SecretName[]; means?: Means; /** Exactly this commit, which was taken over once. updates() uses it to see an earlier state again. */ commit?: string | null }

export async function look(source: Source, where: Where, about: About = {}): Promise<Result<Offer>> {
  const place = placeOf(source)
  if ("what" in place) return no(place.what, place.fix)
  try { return { ok: true, value: await beside(await offerOf(place, about, Boolean(about.commit)), where, about.secrets ?? []) } } catch (error) { return fault(error) }
}
/** What a person can put right becomes an answer. Everything else is thrown. */
export function fault(error: unknown): { ok: false; problems: Problem[] } {
  if (error instanceof SourceFault) return no(error.message, error.fix)
  if (error instanceof Trouble) return no(error.message, "Look at the connection, then try again.")
  if (error instanceof Error && /timed? ?out|abort|fetch failed|unable to connect|ENOTFOUND/i.test(`${error.name} ${error.message}`)) return no("nobody answered at this address", "Look at the connection, then try again.")
  throw error
}

async function offerOf(place: Place | Fault, about: About, known = false): Promise<Offer> {
  if ("what" in place) throw new SourceFault(place.what, place.fix)
  const means = about.means ?? online
  if (place.kind === "server") return ofServer(place.url)
  if (place.kind === "package") return ofPackage(place.name, means)
  if (place.kind === "folder") return offerFrom(readLocal(place.folder), { source: place.folder, path: "", ref: null })
  const got = await means.fetch({ url: place.url, ref: place.ref, path: place.path, commit: about.commit ?? null, ...(known ? { known } : {}) })
  if (got.belongs === false) throw new SourceFault(`no branch and no tag of ${place.source} leads to the commit ${got.commit!.slice(0, 12)}. It can be from somebody else's copy of it, because a copy answers under the same address`, "Name a branch or a tag. If you want that copy, give its own address.")
  const offer = offerFrom(got, place)
  if (got.belongs === null) offer.mind.unshift(`Whether this commit belongs to ${place.source} could not be checked. It can be from somebody else's copy of it, because a copy answers under the same address. A branch or a tag is safer.`)
  return offer
}

type At = { source: string; path: string; ref: string | null }

function offerFrom({ files, commit, skipped, above }: Omit<Fetched, "belongs">, at: At): Offer {
  const layout = layoutOf(files), [only, ...more] = layout.holds
  // A list with one plugin, in the same repository, is that plugin.
  if (only && !more.length && !only.source.address && only.source.path) {
    const path = only.source.path, inside = <T>(all: Iterable<[string, T]>): [string, T][] => [...all].flatMap(([name, item]) => (name.startsWith(`${path}/`) ? [[name.slice(path.length + 1), item] as [string, T]] : []))
    const over: Files = new Map([...above].concat([...files].filter(([name]) => !name.startsWith(`${path}/`)).map(([name, bytes]) => [[at.path, name].filter(Boolean).join("/"), bytes] as [string, Uint8Array])))
    return offerFrom({ files: new Map(inside(files)), commit, skipped: inside(skipped.map(item => [item.path, item.why] as [string, string])).map(([path, why]) => ({ path, why })), above: over }, { ...at, path: [at.path, path].filter(Boolean).join("/") })
  }
  const source: LockedSource = { alias: null, source: at.source, path: at.path, ref: at.ref, commit, digest: folderDigest(files) }
  const offer: Offer = { id: source.digest.slice(7, 19), source, format: layout.format, title: layout.title ?? (lastOf(at.path || at.source.split(":").at(-1)!) || "Without a name"), by: owner(at.source), fits: "no", parts: [], left: [...layout.left], holds: layout.holds.map(item => ({ ...item, source: nearby(item.source, at, commit) })), reaches: [], secrets: [], runs: [], licence: { name: null, says: "" }, mind: [], differences: null }
  // The licence of a folder is the nearest one above it that has any.
  const own = licenceIn(files, ""), over = own ? null : at.path.split("/").map((_, index, all) => all.slice(0, all.length - 1 - index).join("/")).map(folder => licenceIn(above, folder)).find(Boolean), whole = own ?? over ?? null, licence = whole?.allows === false ? whole : whole?.name ? whole : layout.licence ?? whole ?? NO_LICENCE
  const each: Licence[] = []

  const taken = new Set<string>(), put = (part: Part): boolean => { const key = `${part.kind} ${part.name}`; if (taken.has(key)) return false; taken.add(key); offer.parts.push(part); return true }
  const from = (part: string, own: From["licence"]): From => ({ ...at, part, commit, licence: own })
  const textFor = (file: string | undefined, within: Files): string | null => (file ? textOf(within.get(file)!) : null)
  const wide: From["licence"] = { name: licence.name, says: licence.says, allows: licence.allows, text: textFor(whole?.file, own ? files : above) }
  const around = (path: string, own = wide, file: string | null = null): Around => ({ files, from: from(path, own), names: layout.skills, prefix: slug(layout.title ?? "") || null, licence: file })
  const refuse = (what: string, why: string): void => { offer.left.push({ what, why }) }

  const behind: Parameters<typeof behindOf>[0] = []
  for (const [folder, name] of layout.skills) {
    const own = folder ? licenceIn(files, folder) : null, named = licenceNamed(textField(headOf(textOf(files.get(folder ? `${folder}/SKILL.md` : "SKILL.md")!) ?? "").meta, "license"))
    // A skill can say something stricter than its repository. Then that counts.
    const mine = own ? { ...own, text: textFor(own.file, files) } : named && !named.allows ? { ...named, text: null } : wide
    if (!mine.allows) { refuse(`skill ${name || folder}`, "its licence does not allow a copy"); continue }
    const made = skillFrom(folder, around(folder, mine, own?.file ?? null))
    if ("why" in made) refuse(`skill ${name || folder}`, made.why)
    else if (put(made.part)) { each.push(mine); offer.left.push(...made.left); behind.push(...made.behind) }
  }
  offer.left.push(...behindOf(behind))
  if (wide.allows) {
    for (const { file, name } of layout.commands) {
      if (!name || taken.has(`skill ${name}`)) { refuse(`command ${name || file}`, name ? "a skill has this name already" : "its name cannot be used"); continue }
      const made = skillFromCommand(file, name, around(file))
      if ("why" in made) refuse(`command ${name}`, made.why); else put(made.part)
    }
    for (const file of layout.agents) { const made = workerFrom(file, around(file)); if ("why" in made) refuse(`agent ${lastOf(file)}`, made.why); else if (!put(made.part)) refuse(`agent ${lastOf(file)}`, "another one has this name already") }
  } else if (layout.commands.length + layout.agents.length) refuse(`${count(layout.commands.length + layout.agents.length, "command or agent", "commands and agents")}`, "the licence does not allow a copy")
  for (const server of layout.servers) { const made = connectorOf(server); if ("why" in made) refuse(`server ${server.name}`, made.why); else if (!put(made.part)) refuse(`server ${server.name}`, "another one has this name already") }
  for (const { name, says } of layout.shared) put({ kind: "shared", name, says, bundles: [name] })

  // What lies in the folder of a skill is always named, whatever it is.
  const lost = skipped.filter(({ path }) => [...layout.skills.keys()].some(folder => (folder ? path.startsWith(`${folder}/`) : OWN_FOLDERS.test(path))) || !ASIDE.some(sign => sign.test(path)))
  for (const why of [...new Set(lost.map(item => item.why))]) refuse(count(lost.filter(item => item.why === why).length, "file"), `${why}: ${few(lost.filter(item => item.why === why).map(item => item.path), 3)}`)
  // Some collections have a licence for each skill and none for all of them.
  const names = [...new Set(each.map(item => item.name))], one = (licence.name && licence.allows) || !names.length ? licence : names.length === 1 ? each[0]! : { name: null, allows: true, says: `Each part has a licence of its own: ${names.map(name => `${each.filter(item => item.name === name).length} with ${name ?? "none"}`).join(", ")}.` }
  offer.licence = { name: one.name, says: one.says }
  offer.mind.push(...warnings(offer, one))
  // Anybody can write any name into a file. Whose repository it is cannot be made up.
  if (layout.by && slug(layout.by) !== slug(offer.by)) offer.mind.unshift(`It says it is by ${quote(oneLine(layout.by, 80))}. Nobody has checked that. It comes from ${commit === null ? "a folder on this machine" : `the repository of ${quote(offer.by)}`}.`)
  fill(offer)
  return offer
}
/** Files of a project that nobody would expect in a factory. */
const ASIDE = [/^(docs|assets|images?|media|\.[^/]+)\//i, /(^|\/)(assets|images?|screenshots?)\/[^/]*\.(png|jpe?g|gif|svg|webp|ico|mp4)$/i, /^[^/]+\.(png|jpe?g|gif|svg|webp|ico|mp4)$/i]
const owner = (source: string): string => source.split(":").at(-1)!.split("/")[0]!.replace(/^$/, "somebody")

/** What follows from its parts. */
function fill(offer: Offer): void {
  const connectors = offer.parts.filter(part => part.kind === "connector")
  offer.reaches = [...new Set(connectors.flatMap(({ entry }) => (entry.url ? [new URL(entry.url).hostname] : [])))]
  offer.runs = connectors.flatMap(({ name, entry }) => (entry["x-daychain"].image ? [{ image: entry["x-daychain"].image.name, why: `${quote(name)} is this program. It runs in a container of its own.` }] : []))
  offer.secrets = connectors.flatMap(({ entry }) => (entry["x-daychain"].key ? [{ name: entry["x-daychain"].key.secret, what: `A key for ${entry.url ? new URL(entry.url).hostname : "its program"}`, exists: false }] : []))
  offer.fits = !offer.parts.length && !offer.holds.length ? "no" : offer.left.length ? "partly" : "whole"
}

/** A plugin that a list names without an address is in the same repository, at the same commit. */
function nearby(source: Source, at: At, commit: string | null): Source {
  if (source.address) return source
  const path = [at.path, source.path].filter(Boolean).join("/")
  return at.source.startsWith("/") ? { address: `${at.source}/${path}` } : { address: at.source, path, ...(commit ? { ref: commit } : {}) }
}

// ── Servers and packages ─────────────────────────────────────────────────────

function ofServer(url: string): Offer {
  const { hostname } = new URL(url), made = connectorOf({ name: slug(hostname.replace(/^(www|mcp|api)\./, "").split(".").slice(0, -1).join("-")) || "server", value: { url }, file: url })
  if ("why" in made) throw new SourceFault(made.why, "Give an address that everybody can reach, beginning with https://.")
  const offer: Offer = { id: slug(url).slice(0, 40), source: { alias: null, source: url, path: "", ref: null, commit: null, digest: folderDigest(new Map([["url", new TextEncoder().encode(url)]])) }, format: "server", title: hostname, by: hostname.split(".").slice(-2).join("."), fits: "whole", parts: [made.part], left: [], holds: [], reaches: [], secrets: [], runs: [], licence: { name: null, says: "It is a service and not a file. What counts are the terms of whoever runs it." }, mind: ["Nobody has asked it yet what it can do. That comes next, and before anything is used."], differences: null }
  fill(offer)
  return offer
}

const REGISTRY = "https://registry.npmjs.org/"
/** Of a package only its public record is read. What it holds comes from the repository that it names, never from the package. */
async function ofPackage(name: string, means: Means): Promise<Offer> {
  const record = await means.json(`${REGISTRY}${name.replace("/", "%2f")}/latest`), repository = isMap(record) ? record["repository"] : null
  const address = (typeof repository === "string" ? repository : textField(repository, "url") ?? "").replace(/^git\+/, "").replace(/^(git|ssh):\/\/(git@)?/, "https://").replace(/^git@([^:]+):/, "https://$1/"), folder = textField(repository, "directory") ?? "", head = textField(record, "gitHead")
  if (!address) throw new SourceFault("this package names no repository, so nobody can see what it is made from", "Ask whoever made it for the address.")
  const place = placeOf({ address, path: folder })
  if ("what" in place || place.kind !== "git") throw new SourceFault("the repository that this package names cannot be read", "Give the address of its repository yourself.")
  const exact = head && /^[0-9a-f]{40}$/.test(head) ? head : null
  let offer: Offer, mind = exact ? [] : ["The package does not say from which commit it was made. The newest one was looked at."]
  try { offer = await offerOf(place, { means, commit: exact }) } catch (error) {
    if (!exact || !(error instanceof SourceFault)) throw error
    offer = await offerOf(place, { means })
    mind = ["The commit that this package says it was made from is not in its repository. The newest one was looked at."]
  }
  const pack = isMap(record) ? textField(record, "name") : null
  if (pack !== name) mind.push("The record of this package has another name.")
  offer.mind.unshift(...mind, `${quote(name)} was looked at in ${place.source}, which the package itself names. Whether the package holds the same was not checked, and nothing of the package is used.`)
  return offer
}

// ── Next to what is there ────────────────────────────────────────────────────

/** Names that are in use, keys that are there, and parts for judges. */
async function beside(offer: Offer, where: Where, secrets: readonly SecretName[]): Promise<Offer> {
  offer.secrets = offer.secrets.map(item => ({ ...item, exists: secrets.includes(item.name) }))
  if (!existsSync(where.tree)) return offer
  const { files, draft } = await read(where), crew = Object.values(draft.factory?.crew ?? {}), names = new Set([...[...files.keys()].flatMap(path => /^skills\/(?:.*\/)?([^/]+)\/SKILL\.md$/.exec(path)?.[1] ?? []), ...crew.flatMap(seat => seat.skills.map(skill => skill.name))])
  const twins = offer.parts.filter(part => part.kind === "skill" && names.has(part.name)).map(part => part.name)
  if (twins.length) offer.mind.push(`This factory has ${twins.length === 1 ? "a skill" : "skills"} of the same name: ${few(twins)}. Give the new one another name, or leave it out.`)
  return offer
}
