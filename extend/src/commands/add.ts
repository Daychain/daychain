// Plugins and skills from elsewhere: find, look, take over, bring up to date, take
// out. Looking fetches files and runs nothing of them.

import { textOf } from "../../../factory/src/files"
import type { Approval } from "../../../factory/src/contract"
import { isBox } from "../../../factory/src/library"
import type { Card, Choose, Extended, Offer, Part, Principal, PublicList, Source } from "../../contract"
import { add, offerCard, removePart, updates } from "../../plugins"
import { type About, look } from "../../plugins/look"
import { only } from "../../plugins/mind"
import { readWritten } from "../../plugins/skill"
import { count, few, quote } from "../../plugins/text"
import { openTree } from "../../plugins/tree"
import { switchSkills } from "../settings/change"
import { type Agree, type Done, fail, person, type Said, takeIn, valueOf } from "./common"

type By = { by: Principal; via: Approval["via"] }
export type AddWords = { source: Source; /** Only these parts. Left out: every skill. */ parts?: string[] } & Omit<Choose, "parts">
const keyOf = (part: Part): string => `${part.kind}/${part.name}`
const names = (whole: Extended): string[] => whole.vault.see({ person: "person:owner", role: "owner" }, whole.factory).filter(item => item.state !== "missing").map(item => item.name)

export async function pluginFind(words: string, lists: readonly PublicList[], limit = 20): Promise<Said> {
  const found = (await Promise.all(lists.filter(list => list.holds !== "connectors").map(list => list.search(words, limit)))).flat().slice(0, limit)
  return { says: found.length ? found.map(hit => `${hit.source}  ${hit.title}: ${hit.says} (${hit.known.join("; ")})`) : [`Nothing was found for ${quote(words)}. You can also give the address of a repository.`], data: { plugins: found } }
}

/** What is there, what it would become here, what is left out and why. */
export async function pluginLook(whole: Extended, source: Source, about: About = {}): Promise<Said & { offer: Offer; card: Card }> {
  const offer = valueOf(await look(source, whole.where, { secrets: names(whole), ...about })), card = offerCard(offer)
  return { offer, card, says: [...card.says, ...offer.left.map(item => `Left out: ${item.what}, because ${item.why}.`), ...card.mind], data: { offer: { ...offer, parts: offer.parts.map(({ kind, name, says }) => ({ kind, name, says })) } } }
}

/** Connectors in it are not taken over here, because a yes needs to know what they can do: `data.connectors` says how each is connected. */
export async function pluginAdd(whole: Extended, words: AddWords, agree: Agree, { by, via }: By, about: About = {}): Promise<Done> {
  const { offer } = await pluginLook(whole, words.source, about), { source: _, parts = offer.parts.filter(part => part.kind === "skill").map(keyOf), ...choose } = words
  const connectors = offer.parts.flatMap(part => (part.kind === "connector" ? [{ name: part.name, address: part.entry.url ?? null }] : [])), more = connectors.length ? [`It names ${count(connectors.length, "server")}. Connect each on its own: ${few(connectors.map(one => `daychain connectors:add ${one.address ?? one.name}`))}`] : []
  if (!parts.length) return { ok: false, says: [offer.parts.length ? `Choose what to take over: ${few(offer.parts.map(keyOf), 20)}.` : "There is nothing in it that a factory can use.", ...more], data: { offer: offer.id, connectors, holds: offer.holds } }
  const change = valueOf(await add(whole.where, offer, { parts, ...choose })), chosen = offer.parts.filter(part => parts.includes(keyOf(part)) || parts.includes(part.name)), card = offerCard(only(offer, chosen))
  // The words that agents will read are on the card, because a yes is for them.
  const texts = chosen.flatMap(part => (part.kind === "skill" ? part.files.map(file => ({ label: `${part.name}/${file.path}`, text: file.text, strange: true })) : []))
  const done = await takeIn(whole, change, { title: card.title, says: [...change.says, ...card.says.slice(0, 1)], shows: [...card.shows, ...texts], mind: card.mind, answers: card.answers }, agree, by, via)
  return { ...done, says: [...done.says, ...(done.ok ? more : [])], data: { ...done.data, offer: offer.id, commit: offer.source.commit, connectors } }
}

/** The names in the settings of the skills in a part of the list below. */
function skillsIn(whole: Extended, part: string): { name: string; on: boolean }[] {
  const all = whole.resolution().settings.flatMap(({ key, value }) => { const name = /^skills\/(.+)\/on$/.exec(key)?.[1]; return name ? [{ name, on: value === true }] : [] })
  return all.filter(({ name }) => (part.startsWith("skill/") ? name === part.slice(6) : name.startsWith(`@${part.slice(7)}/`)))
}

/** What came from elsewhere, from where, and whether anything of it is used. */
export async function pluginList(whole: Extended): Promise<Said> {
  const opened = await openTree(whole.where)
  if (!opened.ok) return valueOf(opened)
  const skills = [...opened.reading.files].flatMap(([path, bytes]) => { const name = /^skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1], written = name ? readWritten(textOf(bytes) ?? "") : null; return written ? [{ part: `skill/${name}`, roles: written.roles, source: written.from.source, ref: written.from.ref, commit: written.from.commit, licence: written.from.licence }] : [] })
  // Daychain's own parts come with Daychain itself, and `daychain upgrade` moves them.
  const shared = (whole.resolution().asked?.sources ?? []).filter(item => !isBox(item)).map(({ alias, source, ref, commit }) => ({ part: `shared/${alias ?? source}`, roles: [], source, ref, commit, licence: null }))
  const all = [...skills, ...shared].map(one => { const own = skillsIn(whole, one.part); return { ...one, on: !own.length || own.some(skill => skill.on) } })
  return { says: all.length ? all.map(one => `${one.part}  from ${one.source}${one.commit ? ` at ${one.commit.slice(0, 12)}` : ""}${one.roles.length ? `, for ${one.roles.map(role => role.replace("_", " ")).join(", ")}` : ""}${one.on ? "" : ", switched off"}.`) : ["Nothing came from elsewhere."], data: { plugins: all } }
}

/** Looks at every source again, or at one, for exactly the state that was shown. Each one that has something new is a card of its own, and each no stays a no for that one only. */
export async function pluginUpdate(whole: Extended, agree: Agree, { by, via }: By, about: About = {}, only: { source: string; digest?: string } | null = null): Promise<Done> {
  const { offers, problems } = await updates(whole.where, { secrets: names(whole), ...about }), says: string[] = problems.map(item => `${item.what}. ${item.fix}`), taken: string[] = []
  for (const offer of offers) {
    if (only && (only.source !== offer.source.source || (only.digest !== undefined && only.digest !== offer.id))) continue
    const card = offerCard(offer)
    if (!offer.parts.length) { says.push(...card.says.slice(1, -1), ...offer.mind); continue }
    const done = await takeIn(whole, valueOf(await add(whole.where, offer, { parts: offer.parts.map(keyOf) })), card, agree, by, via)
    if (done.ok) taken.push(offer.source.source)
    says.push(...done.says)
  }
  return { ok: taken.length > 0, says: says.length ? says : ["Everything is as new as at its source."], data: { taken, offers: offers.map(offer => ({ source: offer.source, differences: offer.differences })), problems } }
}

/** One part, or everything that came from one source, off or on again. Its files stay. */
export async function pluginSwitch(whole: Extended, what: string, on: boolean, agree: Agree, { by, via }: By): Promise<Done> {
  person(by)
  const all = (await pluginList(whole)).data["plugins"] as { part: string; source: string }[], parts = all.filter(one => one.source === what || one.part === what).map(one => one.part)
  if (!parts.length) fail(`nothing here came from ${quote(what)}`, all.length ? `There is: ${few([...new Set(all.map(one => one.part))], 20)}.` : "Nothing came from elsewhere yet.")
  const skills = parts.flatMap(part => skillsIn(whole, part).map(skill => skill.name))
  if (!skills.length) fail(`${quote(what)} has no skills`, "Only skills can be switched off. To be without its workers, name others for the steps of the work, or take it out.")
  const title = `Switch ${parts.length > 1 ? `everything from ${what}` : what.replace("/", " ")} ${on ? "on" : "off"}?`, says = [`${on ? "Agents are offered again" : "Agents are not offered any more"}: ${few(skills, 20)}.`]
  return takeIn(whole, valueOf(await switchSkills(whole.where, skills, on, says)), { title, answers: [{ key: "yes", label: on ? "Switch it on" : "Switch it off" }, { key: "no", label: "Leave it as it is" }] }, agree, by, via)
}

/** One part, such as "skill/plant-names", or everything that came from one source. */
export async function pluginRemove(whole: Extended, what: string, agree: Agree, { by, via }: By): Promise<Done> {
  const came = ((await pluginList(whole)).data["plugins"] as { part: string; source: string }[]).filter(one => one.source === what).map(one => one.part)
  return takeIn(whole, valueOf(await removePart(whole.where, came.length ? came : what)), { title: `Take ${came.length ? `everything from ${what}` : what.replace("/", " ")} out?`, answers: [{ key: "yes", label: "Take it out" }, { key: "no", label: "Leave it" }] }, agree, by, via)
}
