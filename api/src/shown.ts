// What a person reads before they say yes has to be the whole of it. A handler says in its own sentences what would happen. Whatever was given and
// does not stand in them, in full, is written under them here, so that no operation can hide a part of its input, also none that comes later.

import { operation, target, type JsonSchema, type Name } from "../operations"
import { line, listed, upper, whole } from "./words"

/** These only say which project, or prove what was seen. */
const NOT_SAID = new Set(["project", "seen", "proof", "if"])
/**
 * `answer`: a public key. It is no secret and says nothing to a person: that both windows show the same code tells which device it is.
 * `lifts`: the machine's words for what held the work back. The call is refused unless they are all that there is to lift, and each stands in the
 * sentence in plain words, so nothing is hidden without them.
 */
const NOT_SAID_THERE: Partial<Record<Name, string>> = { "proofs.add": "answer", "work.resume": "lifts" }
/** "budgetUsd" → "budget usd". */
const words = (field: string): string => field.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase()
const flat = (text: string): string => line(text).replaceAll('"', "'")

type Given = { at: string; says: string; is: string | null }
function* given(schema: JsonSchema, value: unknown, at: string): Generator<Given> {
  const s = target(schema)
  if (value === undefined || value === null) return
  if (s.anyOf) return yield* given(s.anyOf.find(part => part.type !== "null") ?? {}, value, at)
  if (s["x-secret"]) return yield { at, says: "It was given, and it is not shown here.", is: null }
  if (typeof value === "string") return yield { at, says: whole(value), is: flat(value) }
  if (typeof value === "number") return yield { at, says: String(value), is: String(value) }
  if (typeof value === "boolean") return yield { at, says: value ? "yes" : "no", is: null }
  if (Array.isArray(value)) {
    if (!target(s.items ?? {})["x-secret"] && value.every(item => typeof item === "string" || typeof item === "number")) return yield { at, says: value.length ? listed(value.map(item => (typeof item === "string" ? whole(item) : String(item)))) : "none", is: null }
    for (const [i, item] of value.entries()) yield* given(s.items ?? {}, item, `${at} ${i + 1}`)
    return
  }
  for (const [name, inside] of Object.entries(value)) yield* given(s.properties?.[name] ?? {}, inside, at ? `${at}, ${words(name)}` : words(name))
}

/** The sentences, and after them everything of the input that is not in them. `stands`: what the handler has said in words there, in place of a number. */
export function complete(name: Name, input: unknown, would: readonly string[], costs: string | null, stands: readonly string[] = []): string[] {
  const { properties = {} } = operation(name).in, all = Object.entries((input ?? {}) as Record<string, unknown>).filter(([field]) => !NOT_SAID.has(field) && NOT_SAID_THERE[name] !== field && !stands.includes(field)).flatMap(([field, value]) => [...given(properties[field] ?? {}, value, words(field))]), said = flat([...would, costs ?? ""].join(" "))
  // A number is only there as a number of its own: 5 does not stand in 50, and "2.50" is 2.5.
  const has = (is: string): boolean => (/^-?\d+(\.\d+)?$/.test(is) ? new RegExp(`(?<![\\d.])${is.replace(".", "\\.")}${is.includes(".") ? "0*" : "(?:\\.0+)?"}(?![\\d.]*\\d)`).test(said) : said.includes(is))
  // Of a list each part counts for itself, and a list that is there in whole is not written twice.
  const listsIn = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.every(item => (typeof item === "string" || typeof item === "number") && has(flat(String(item))))
  const lists = new Set(Object.entries((input ?? {}) as Record<string, unknown>).filter(([, value]) => listsIn(value)).map(([field]) => words(field)))
  return [...would, ...all.filter(({ at, is }) => !lists.has(at) && (is === null || !has(is))).map(({ at, says }) => `${upper(at)}: ${says}${/[.!?]$/.test(says) ? "" : "."}`)]
}
