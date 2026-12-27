// What agents are told differently because of a change: every line of the words of a worker, and of every skill that somebody gets. A description says
// when a skill is opened, and not what stands in it. So an owner who only read that would say yes to orders that they never saw.

import type { Setting, Tried, Value } from "./contract"
import { changes, plainly } from "./guard"
import type { Draft } from "./resolve"

type Said = Pick<Setting, "key" | "value">

/**
 * A skill of the factory's own that took the place of a shared one stands under the name of that one. Else a copy of it would read as if everybody lost
 * the skill, although the same roles get the same words.
 */
export function inPlace(all: readonly Said[]): Map<string, Value> {
  const values = new Map(all.map(({ key, value }) => [key, value]))
  for (const [key, roles] of [...values]) {
    const [, shared, name] = /^(skills\/@[^/]+\/(.+))\/roles$/.exec(key) ?? [], own = `skills/${name}`
    if (!shared || !Array.isArray(roles) || roles.length || !values.has(own)) continue
    for (const part of ["", "/on", "/roles", "/text"]) { if (values.has(`${own}${part}`)) values.set(`${shared}${part}`, values.get(`${own}${part}`)!); values.delete(`${own}${part}`) }
  }
  return values
}

/** The words by the key of their setting. Those of a skill have none, because nobody sets them line by line: they stand under `skills/<skill>/text`. */
function words({ settings, library }: Draft): Map<string, string> {
  const shelves = library ? [["", { shelf: library.tree, skills: library.tree.skills }] as const, ...library.imports] : []
  const texts = shelves.flatMap(([from, { shelf, skills }]) => skills.flatMap((at): Said[] => {
    const skill = shelf.skill(at)
    return skill ? [{ key: `skills/${from && `@${from}/`}${at.path}/text`, value: [skill.body, ...skill.files.flatMap(({ path, text }) => [`${path}:`, text])].join("\n") }] : []
  }))
  const values = inPlace([...settings, ...texts]), got = (skill: string): boolean => { const roles = values.get(`${skill}/roles`); return values.get(`${skill}/on`) === true && Array.isArray(roles) && roles.length > 0 }
  return new Map([...values].flatMap(([key, value]) => (typeof value === "string" && (/^workers\/.+\/instructions$/.test(key) || (/^skills\/.+\/text$/.test(key) && got(key.slice(0, -"/text".length)))) ? [[key, value] as const] : [])))
}

/** Nothing is cut here: what is left out could be what matters. */
export function toldBy(before: Draft, after: Draft): Tried["told"] {
  const [old, now] = [words(before), words(after)]
  return [...new Set([...old.keys(), ...now.keys()])].sort().map(key => { const [was, is] = [old.get(key), now.get(key)]; return { key, says: is === undefined ? plainly(was!, "").map(line => `takes out ${line}`) : changes(was ?? null, is, "") } }).filter(({ says }) => says.length)
}
