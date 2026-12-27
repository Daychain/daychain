// "T9", "VAL-BOOK-004", "F13", "attempt 24", "coder-1", "proof 278db01d": agents and the record call things by short codes, and a person never sees one.
// Here each becomes the name of the thing, with the place where it stands, so that it can be opened. named.ts and shape.ts send every text of an agent
// through this on its way to a person: to the app, the command line, a notice or a report.
//
// Nothing else of a text is touched. A code that nobody knows here stays as it is, because "T4" can be a size of paper, unless it can be nothing else.

import type { Id } from "../protocol"

export type LinkKind = "goal" | "task" | "question" | "agent" | "point" | "finding" | "attempt" | "proof" | "run"
/** What a code stands for. `place`: of a point among those of its goal, the first is 1. `is`: of a file of proof what it is, "picture". */
export type Thing = { kind: LinkKind; id: Id; goal: Id | null; name: string; place?: number; is?: string }
export type Look = (code: string, goal: Id | null) => Thing | null
/** Where the name of a thing stands in the text. A point is known by its id and its goal together. */
export type Link = { start: number; length: number; kind: LinkKind; id: Id; goal?: Id }
export type Spelled = { text: string; links: Link[] }

const ROLES = "planner|tester|coder|senior|reviewer|signer|user_tester|rescuer|explorer|orchestrator"
const POINT = "VAL-[A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*", HEX = "(?:run-[\\w-]+\\.)?[0-9a-f]{8}", BEFORE = "(?<![\\p{L}\\p{N}_./#@$=:-])", AFTER = "(?![\\p{L}\\p{N}_=-]|\\.\\w)"
const FILES = "screenshots?|pictures?|images?|videos?|recordings?|traces?|captures?|proofs?|evidence", AND = "(?:\\s*(?:,|\\/|&|and|or)\\s*(?:and\\s+|or\\s+)?)"
/** Everything that can be a code, the longer forms first. */
const CODES = new RegExp([
  // Of a goal: "VAL-A-001..006", "VAL-A-001 through VAL-A-004", "VAL-A-001, -002 and -003", "VAL-A-*".
  `(?<range>(?<!\\w)(?<from>${POINT}-\\d+)\\s*(?:\\.{2,3}|…|–|—|-|\\bto\\b|\\bthrough\\b|\\buntil\\b)\\s*(?<to>${POINT}-\\d+|-?0\\d{1,3}|(?<=\\.{2,3}|…|–|-)\\d{1,4})(?!\\d))`,
  `(?<several>(?<!\\w)(?<first>${POINT}-\\d+)(?<rest>(?:${AND}-?0\\d\\d(?!\\d|[:.]\\d))+))`,
  `(?<point>(?<!\\w)${POINT}-\\d+(?!\\d))`,
  `(?<all>(?<!\\w)${POINT}(?:-?\\*)?(?![\\w-]))`,
  `(?<tries>${BEFORE}(?:the\\s+)?attempts?\\s+(?<numbers>\\d+(?:(?:${AND}|\\s*(?:to|-|–)\\s*)\\d+)*)(?!\\s+of\\s+\\d)${AFTER})`,
  `(?<shown>(?<article>\\b(?:the|a|an|this|that|its|my|your)\\s+)?\\b(?<noun>${FILES})\\s+(?:codes?\\s+|ids?\\s+)?\`?(?<files>${HEX}(?:\`?${AND}\`?${HEX})*)\`?(?![\\w-]))`,
  `(?<run>(?<![\\w-])run-\\d{14}-[0-9a-f]{6}(?![\\w-]))`,
  `(?<commit>(?:\\s+(?:as|at))\\s+\`?[0-9a-f]{7,40}\`?(?![\\w-])|\\b(?:commit|revision)\\s+\`?(?=[0-9a-f]*\\d)[0-9a-f]{7,40}\`?(?![\\w-]))`,
  `(?<seat>(?<![\\p{L}\\p{N}_./-])(?:agent:)?(?<role>${ROLES})-(?<n>[1-9]\\d*)${AFTER})`,
  `(?<file>(?<![\\w./#-])${HEX}(?![\\w-]))`,
  `(?<short>${BEFORE}[TGFQ][1-9]\\d{0,5}${AFTER})`,
  `(?<tool>\\bnew_browser\\b)`,
].join("|"), "giu")
const ONE = new RegExp(CODES.source, "iu")
// "t9" and "val-…" are words of a product. Only seats and the words around a code are written in any way.
const isCode = (text: string): boolean => /^(?:VAL-[A-Z]|[TGFQ]\d)/.test(text)

/** What stands in marks of code is a command or a name from the program, and it only works as it is. A code alone in such marks is one all the same. */
const MARKED = /```[\s\S]*?```|`[^`\n]*`/g
function spans(text: string): [number, number][] {
  return [...text.matchAll(MARKED)].filter(({ 0: found }) => { const inner = found.replace(/^`+|`+$/g, "").trim(); const code = ONE.exec(inner); return !(code && code[0].trim() === inner) }).map(found => [found.index, found.index + found[0].length])
}
const numbersIn = (text: string): string[] => [...text.matchAll(/\d+/g)].map(found => found[0])
const lower = (text: string): string => text.slice(0, 1).toLowerCase() + text.slice(1)
const upper = (text: string): string => text.slice(0, 1).toUpperCase() + text.slice(1)

type Found = { at: number; text: string; groups: Record<string, string | undefined> }
function* found(text: string): Generator<Found> {
  const code = spans(text)
  for (const one of text.matchAll(CODES)) {
    const groups = one.groups ?? {}
    if (code.some(([from, to]) => one.index >= from && one.index < to)) continue
    if ((groups["range"] ?? groups["several"] ?? groups["point"] ?? groups["all"] ?? groups["short"]) !== undefined && !isCode(one[0])) continue
    yield { at: one.index, text: one[0], groups }
  }
}
/** The same point with another number: VAL-A-001 and "-003" give VAL-A-003. */
const numbered = (first: string, number: string): string => { const own = /\d+$/.exec(first)![0]; return first.slice(0, -own.length) + number.replace(/^-/, "").padStart(own.length, "0") }
const lastOf = ({ from = "", to = "" }: Found["groups"]): string => (/^VAL-/.test(to) ? to : numbered(from, to))

/** Every code of a text that has to be looked up. An attempt is written "#24". */
export function codesIn(text: string): string[] {
  if (!/VAL-|[TGFQ]\d|-\d|[0-9a-f]{8}|attempt/i.test(text)) return []
  return [...new Set([...found(text)].flatMap(({ groups: g }) => (g["range"] ? [g["from"]!, lastOf(g)] : g["several"] ? [g["first"]!, ...numbersIn(g["rest"]!).map(number => numbered(g["first"]!, number))]
    : g["tries"] ? numbersIn(g["numbers"]!).map(number => `#${number}`) : g["files"] ? [...g["files"].matchAll(new RegExp(HEX, "g"))].map(found => found[0]) : g["point"] ? [g["point"]] : g["short"] ? [g["short"]] : g["file"] ? [g["file"]] : g["run"] ? [g["run"]] : [])))]
}

/** A title inside a sentence of somebody else. */
export const titled = (name: string, most = 100): string => {
  const line = name.replace(/\s+/g, " ").trim().replace(/[“”"]/g, "'").replace(/(?<![.])\.$/, "")
  if (line.length <= most) return `“${line}”`
  const cut = line.slice(0, most - 1), end = cut.lastIndexOf(" ")
  return `“${(end > most / 2 ? cut.slice(0, end) : cut).replace(/[\s,;:(–-]+$/, "")}…”`
}
const flat = (text: string): string => text.replace(/[“”"']/g, "").replace(/\s+/g, " ").trim().toLowerCase()
/** The same title, also when one of them was cut. */
const isTitle = (said: string, name: string): boolean => { const a = flat(said).replace(/…$/, ""), b = flat(name).replace(/…$/, ""); return a === b || (a.length > 20 && b.startsWith(a)) || (b.length > 20 && a.startsWith(b)) }

/** A text with names in place of codes. `goal`: what it is about. The same point id can stand for something else in another goal. */
export function spelled(raw: string, look: Look, goal: Id | null = null): Spelled {
  // A code that stands alone in marks of code is only a code. Its name needs none.
  const text = raw.includes("`") ? raw.replace(/`([^`\s]{2,40})`/g, (all, inner: string) => (codesIn(inner).some(code => (code === inner || code === `#${inner}`) && look(code, goal) !== null) ? inner : all)) : raw
  let out = "", at = 0
  const links: Link[] = []
  /** Writes a name, and what of it can be opened. */
  const put = (words: string, thing: Thing | null, begins: boolean): void => {
    const says = begins ? upper(words) : words
    if (thing) links.push({ start: out.length, length: says.length, kind: thing.kind, id: thing.id, ...(thing.goal !== null && thing.kind !== "goal" ? { goal: thing.goal } : {}) })
    out += says
  }
  for (const one of found(text)) {
    if (one.at < at) continue
    const g = one.groups, before = text.slice(0, one.at), begins = /(?:^|[.!?:]["”’)]?\s+|\n\s*(?:[-*] )?)$/.test(before), of = (code: string): Thing | null => look(code, goal), noun = (words: string): boolean => new RegExp(`\\b(?:${words})s?\\s+$`, "i").test(before)
    let end = one.at + one.text.length
    out += text.slice(at, one.at)
    if (g["range"]) {
      const from = of(g["from"]!), to = of(lastOf(g)), first = from?.place ?? Number(/\d+$/.exec(g["from"]!)![0]), last = to?.place ?? Number(/\d+$/.exec(lastOf(g))![0])
      put(`${noun("point|behaviour|assertion|check") ? "" : "points "}${Math.min(first, last)} to ${Math.max(first, last)}`, from, begins)
    } else if (g["several"]) {
      const all = [g["first"]!, ...numbersIn(g["rest"]!).map(number => numbered(g["first"]!, number))].map(of)
      if (all.some(thing => thing === null)) put(`${all.length} points`, all.find(thing => thing !== null) ?? null, begins)
      else for (const [i, thing] of all.entries()) { out += i === 0 ? "" : i === all.length - 1 ? " and " : ", "; put(titled(thing!.name), thing, false) }
    } else if (g["point"]) {
      const thing = of(g["point"])
      if (thing) end = named(thing, end); else put(noun("a|the|this|that|each|point") ? "point" : "a point", null, begins)
      if (!thing && noun("point")) out = out.replace(/point$/, "").replace(/\s+$/, "")
    } else if (g["all"]) {
      out = out.replace(/\b(?:the|all|every|all the)\s+$/i, "")
      const more = /^\s+(?:points?|behaviours?|assertions?|checks?)\b/i.exec(text.slice(end))
      put("these points", null, begins || out === "")
      if (more) end += more[0].length
    } else if (g["tries"]) {
      const all = numbersIn(g["numbers"]!), thing = of(`#${all[0]}`)
      if (!thing) out += one.text
      else put(all.length > 1 ? "earlier tries" : "an earlier try", thing, begins)
    } else if (g["shown"]) {
      const thing = [...g["files"]!.matchAll(new RegExp(HEX, "g"))].map(found => of(found[0])).find(thing => thing !== null) ?? null, said = g["noun"]!, many = /s$/i.test(said), is = /^(?:proof|evidence|capture)/i.test(said) ? thing?.is ?? "proof" : said.replace(/s$/i, "")
      const article = g["article"] ?? (/\($/.test(before) || many || noun("a|an|the|see|and") ? "" : "the ")
      put(`${article}${lower(is)}${many && !/s$/.test(is) ? "s" : ""}`, thing, begins)
    } else if (g["file"]) {
      const thing = of(g["file"])
      if (thing?.kind === "proof") put(`${noun("the|a|an") ? "" : "the "}${thing.is ?? "proof"}`, thing, begins); else out += one.text
    } else if (g["run"]) { const thing = of(g["run"]); put(noun("the|a|an") ? "earlier check" : "an earlier check", thing, begins) }
    else if (g["commit"]) { if (!/^\s+(?:as|at)/i.test(one.text)) put(noun("the|a|this|that|last|previous|earlier") ? "state" : "an earlier state", null, begins) }
    else if (g["seat"]) {
      const seat = `${g["role"]!.toLowerCase()}-${g["n"]}`, thing = of(seat)
      if (thing) put(thing.name, thing, false); else put(`${noun("the|a|an") ? "" : "the "}${g["role"]!.toLowerCase().replaceAll("_", " ")}`, null, begins)
    } else if (g["short"]) {
      const thing = of(g["short"])
      if (!thing) out += one.text
      else if (thing.kind === "finding" && !noun("finding|fault|issue|problem") && !/\b(?:the|this|that|an?|its|each|any)\s+(?:[\w-]+\s+)?$/i.test(before)) { put("the fault", null, begins); out += " "; put(titled(thing.name), thing, false) }
      else end = named(thing, end)
    } else if (g["tool"]) put(noun("a|the") ? "fresh browser" : "a fresh browser", null, begins)
    at = end
  }
  return { text: links.length || at ? out + text.slice(at) : text, links }

  /** Its title. When that stands right behind the code already, it is not said twice. Gives where the text goes on. */
  function named(thing: Thing, end: number): number {
    const after = text.slice(end), quoted = /^,?\s*\(?(["“])([^"”]{1,400})["”]\)?/.exec(after)
    if (quoted && isTitle(quoted[2]!, thing.name)) { put(`${quoted[1]}${quoted[2]}${quoted[1] === "“" ? "”" : "\""}`, thing, false); return end + quoted[0].length }
    put(titled(thing.name), thing, false)
    // "VAL-A-001 does not hold: Show free half-hours" says it once more at the end.
    const told = /^( (?:does not hold|holds|is proven|is not right|not seen yet|not proven|nobody can try it here))(?: \([^)]*\))?: ([^\n]{3,400})$/.exec(after)
    if (told && isTitle(told[2]!, thing.name)) { out += told[1]; return text.length }
    const again = /^: ([^\n]{3,400})$/.exec(after)
    if (again && isTitle(again[1]!, thing.name)) return text.length
    return end
  }
}
