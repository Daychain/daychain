// Whether words of somebody else stand in what the Orchestrator reads. The catalogue marks the fields that can hold them, and in the sentences of the
// service they stand in quotation marks (api/src/words.ts). From the first such word on, a change waits for the person's yes: whoever wrote it could
// have written it for the one who reads it here.

import { fault, type JsonSchema, target } from "../../../api/operations/schema"

/** What is not somebody else's: what the person wrote, and names that they know already. */
export type Own = { /** Their messages, as they wrote them. */ said: string[]; /** Titles of goals that they gave, their own name, the project's and the factory's. */ known: string[] }

const even = (text: string): string => text.replaceAll("\"", "'").replace(/\s+/g, " ").replace(/…$/, "").trim().toLowerCase()
/** A single word is a name, and nobody can be told what to do with one. */
const isName = (text: string): boolean => /^\S{0,60}$/.test(text.trim())
const isOwn = (text: string, own: Own): boolean => { const part = even(text); return [...own.said, ...own.known].some(whole => even(whole).includes(part)) }
const counts = (text: string, own: Own): boolean => !isName(text) && !isOwn(text, own)

/** In a sentence of the service. */
export const isQuoted = (words: string, own: Own): boolean => [...words.matchAll(/"([^"]*)"/g)].some(([, part]) => counts(part!, own))

/** In what an operation answered. What its schema does not describe counts as somebody else's. */
export function isForeign(schema: JsonSchema, value: unknown, own: Own, field = ""): boolean {
  const it = target(schema)
  if (value === null || value === undefined) return false
  if (it.anyOf) { const fits = it.anyOf.filter(part => fault(part, value) === null); return (fits.length ? fits : it.anyOf).some(part => isForeign({ ...part, ...(it["x-foreign"] ? { "x-foreign": true } : {}) }, value, own, field)) }
  if (typeof value === "string") return (it["x-foreign"] && field !== "words") || (!it.type && !it.enum) ? counts(value, own) : isQuoted(value, own)
  if (Array.isArray(value)) return value.some(item => isForeign(it.items ?? {}, item, own, field))
  if (typeof value !== "object") return false
  const more = typeof it.additionalProperties === "object" ? it.additionalProperties : {}
  return Object.entries(value).some(([name, inside]) => isForeign(it.properties?.[name] ?? more, inside, own, name))
}

const lines = (text: string): string => text.replace(/[^\S\n]+/g, " ").replace(/ ?\n[\n ]*/g, "\n").trim()
/** Whether a text is made of whole sentences of the person's own messages and of nothing else, word for word. Half a sentence can say the opposite of the
 * whole one. People write in bits, so the sentences can come from several messages. */
export const isSaid = (text: string, own: Own): boolean => isPartOfOne(text, own) || (text.trim() !== "" && lines(text).split(/(?<=[.!?])\s+|\n/).every(sentence => isPartOfOne(sentence, own)))
/** Whether a sentence begins at this place. Before it there can be another one, or the names of whom it is for: "@Quin can the button be green". It
 * goes back name by name and over a few of them, because one pattern for all of it takes seconds on a message full of names. */
function beginsAt(all: string, at: number): boolean {
  for (let names = 0; names <= 10; names++) {
    if (at === 0 || all[at - 1] === "\n" || (all[at - 1] === " " && /[.!?]/.test(all[at - 2] ?? ""))) return true
    let from = at - 1
    while (from > 0 && at - from < 100 && !/\s/.test(all[from - 1]!)) from--
    if (all[at - 1] !== " " || !/^@[\p{L}\p{N}_-]+[,:]?$/u.test(all.slice(from, at - 1))) return false
    at = from
  }
  return false
}
function isPartOfOne(text: string, { said }: Own): boolean {
  const part = lines(text).replace(/[.!?]+$/, "").toLowerCase()
  return part !== "" && said.some(message => {
    const all = lines(message).toLowerCase()
    for (let at = all.indexOf(part); at >= 0; at = all.indexOf(part, at + 1)) if (beginsAt(all, at) && /^(?:$|[.!?]+(?:\s|$)|\n)/.test(all.slice(at + part.length))) return true
    return false
  })
}
