// The only words that may leave the factory about an improvement. Out go title, sentence, state and proof in words, and what a link needs. Never what a
// report said, what it cost, which model, which person, a file or an address, or anything that looks like a key. Two nets: each kind of thing by its
// form, and by name what the service knows of its people, models and customers.
//
// Nets have holes: no list knows the name of a customer that nobody told it. So where strangers read, nothing is patched up. A text in which anything
// was found stays here until a person has written it so that everybody may read it.

import { redactOutside } from "../../../engine/src/loop/redact"
import type { Hide } from "./factory"
import { isHole } from "./hole"
import type { Improvement, PublicText, State } from "./types"
import { count, day, oneLine, upper } from "./words"

const SAYS: Record<State, string> = {
  new: "New. Nobody has looked at it yet.", ready: "Understood. It is in the order of what comes next.", working: "Being repaired.", watching: "Proven in the factory. It is watched to see whether it comes back.",
  better: "Better. It did not come back.", declined: "Put aside.", quiet: "Not seen again for a long time.", joined: "Part of another improvement.",
}

/** Things that are known by their form, each with what a person is told. The wide ones first, so that nothing of an address stays behind. */
const FORMS: [RegExp, string][] = [
  [/\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s"'`<>]+/gi, "a web address"],
  [/\\\\[\w.$-]+(?:\\[^\s"'`,;<>]+)+/g, "a folder of a computer"],
  // Two or more parts, or one below a home folder, is a place on some computer. "and/or" in a sentence stays.
  [/(?:~|\/(?:Users|home|Volumes|private|tmp|var|opt|root|mnt|etc|srv|data|Applications|Library)\b|[A-Za-z]:\\)[^\s"'`,;()<>]*/g, "a folder of a computer"],
  [/(?<![\w/])(?!\d+(?:\/\d+)+(?![\w./-]))\/?(?:[\w.@+-]+\/){2,}[\w.@+-]*/g, "a file"],
  [/(?<![\w/])(?:fix|feat|feature|bugfix|hotfix|chore|release|docs|test|refactor|wip)\/[\w.@/+-]+/gi, "a branch"],
  [/(?<![\w/])\/[a-z][\w.@+-]*(?=$|[\s,;:.!?)"'])/gi, "an address in the product"],
  // "24/7" is none, and above "3/1/2027" is none.
  [/(?<![\w/])(?!\d+(?:\/\d+)+(?![\w./-]))[\w@+-]+\/[\w.@+-]*[\d._-][\w.@+-]*/g, "a file"],
  // The bare name of a file with code goes, or no check could ever be told by its name. What people keep in files does not.
  [/(?<![\p{L}\p{N}_])[\p{L}\p{N}_@+-][\p{L}\p{N}_.@+-]*\.(?:json|ya?ml|toml|ini|env|conf|cfg|lock|md|txt|log|csv|xlsx?|docx?|pptx?|pdf|png|jpe?g|gif|svg|webp|heic|mp4|mov|zip|tar|gz|tgz|sql|sqlite3?|db|pem|key|crt|p12|bak)(?!\.?[\p{L}\p{N}])/giu, "a file"],
  [/(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?![\w.]\d)/g, "an address of a computer"],
  [/(?<![\w:])(?:[0-9a-f]{0,4}:){3,}[0-9a-f]{0,4}(?![\w:])/gi, "an address of a computer"],
  [/\blocalhost(?::\d+)?\b/gi, "an address of a computer"],
  [/(?<![\p{L}\p{N}@.-])(?:[a-z0-9][a-z0-9-]{0,62}\.)+(?!(?:[cm]?[jt]sx?|py|rb|go|java|kt|swift|php|cpp|hpp|html?|s?css|vue|svelte)(?![a-z0-9-]))[a-z]{2,24}(?::\d+)?(?!\.?[\p{L}\p{N}])/giu, "a web address"],
  [/\b(?:passwords?|passwd|passphrase|pin|passcode|secret|api key|wachtwoord|kennwort|passwort|mot de passe)\b\s*(?:is|was|=|:|ist|est)\s*\S+/gi, "a password"],
  [/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g, "a bank account"],
  [/(?<![\p{L}\p{N}])(?=[\p{L}\p{N}_-]*\d)(?=[\p{L}\p{N}_-]*\p{L})[\p{L}\p{N}_-]{16,}(?![\p{L}\p{N}])|(?<!\d)\d{12,}(?!\d)/gu, "something that looks like a key"],
  [/(?<![\w.])(?:\+|00)\d[\d\s().-]{6,}\d(?!\w)|(?<![\w.])\(?0\d{1,4}\)?[\s./-]?\d[\d\s.-]{4,}\d(?!\w)/g, "a phone number"],
  [/(?:[$€£¥]\s?\d[\d.,]*(?:\s?(?:k|m|million|thousand)\b)?|\b(?:USD|EUR|GBP|CHF|JPY|SEK|NOK|DKK|PLN|CAD|AUD)\s?\d[\d.,]*|\b\d[\d.,]*\s?(?:[$€£¥]|(?:USD|EUR|GBP|CHF|JPY|SEK|NOK|DKK|PLN|CAD|AUD|dollars?|euros?|cents?|pounds?)\b))/gi, "an amount of money"],
  [/\b(?:chat)?gpt\b(?:[-\s]?v?\d[\w.-]*)?|\b(?:claude|gemini|llama|mistral|mixtral|qwen|deepseek|grok|codex|kimi)\b(?:[-\s](?:opus|sonnet|haiku|pro|flash|mini|nano|max|ultra|turbo|v?\d[\w.-]*)\b)*(?:-[\w.]+)*|\b(?:opus|sonnet|haiku|glm|phi|gemma|command-r)(?:[-\s]?v?\d[\w.-]*|(?:-[\w.]+)+)|\bo[134](?:-(?:mini|pro|preview))?\b/gi, "the name of a model"],
  [/\b\d[\d.,]*\s?[km]?\s?tokens\b/gi, "a number of tokens"],
]
const GAP = "[…]"

/** Names that are ordinary words as well. In small letters they are only the word. */
const WORDS = new Set("amber angel art august autumn bill bob buck carol chance charity chase chip christian clay dale dawn daisy dean drew earl eve faith felicity frank gene gill grace grant guy harmony hope hunter iris ivy jack jade jasmine jean joy june king lane lee lily mark may max melody mercy miles nick norm olive page paige pat pearl penny pierce price ray reed rich rob robin rose ruby sandy sky star sue summer sunny ted trinity victor violet ward will wood young".split(" "))
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const whole = (word: string, flags = "giu"): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, flags)
function namesIn({ people, words }: Hide): RegExp[] {
  const found: RegExp[] = [], once = (all: string[]): string[] => [...new Set(all.map(one => one.normalize("NFC").trim()).filter(one => one.length > 1))].sort((a, b) => b.length - a.length)
  // The longest first, so that "Anna de Vries" does not leave "de Vries" behind. In the name of a file or a branch the parts hang together in other ways.
  for (const name of once(people)) found.push(whole(name.split(/[\s_-]+/).map(escaped).join("[\\s_.-]*")))
  for (const name of once(words)) found.push(whole(escaped(name)))
  for (const part of once(people.flatMap(name => name.normalize("NFC").split(/[\s_.-]+/)))) if (part.length > 2) found.push(WORDS.has(part.toLowerCase()) ? whole(escaped(part[0]!.toUpperCase() + part.slice(1).toLowerCase()), "gu") : whole(escaped(part)))
  return found
}

/** The text without what may not leave, and what was found in it, in words for a person here. */
export function washed(text: string, hide: Hide, most: number): { text: string; found: string[] } {
  const found = new Set<string>(), from = text.normalize("NFC")
  let out = redactOutside(from)
  if (out !== from) found.add("a key, a password or an address of a person")
  for (const [form, what] of FORMS) out = out.replace(form, () => { found.add(what); return GAP })
  for (const name of namesIn(hide)) out = out.replace(name, () => { found.add("a name that stays in the factory"); return GAP })
  return { text: oneLine(out, most), found: [...found] }
}
export const cleaned = (text: string, hide: Hide, most: number): string => washed(text, hide, most).text

/** What the list knows of an improvement besides its words. */
export type Inside = {
  hole: boolean
  /** Why a person keeps it here. */
  kept: string | null
  /** Why nobody has read what a program wrote. */
  unread: string | null
  hide: Hide
}
const HOLE = "It is about a hole in security, and strangers can read that place. It stays here until it is repaired and somebody decides otherwise."

export function publicText(one: Improvement, { hole, kept, unread, hide }: Inside, place: { public: boolean }): PublicText {
  if (kept !== null) return { ok: false, why: `Somebody here said that it stays in the factory: ${kept}` }
  if (hole && place.public) return { ok: false, why: HOLE }
  if (unread !== null) return { ok: false, why: unread }
  const { proof } = one, proven = proof !== null && (one.state === "watching" || one.state === "better"), points = proven && proof.how === "goal" ? proof.points.slice(0, 20) : []
  // The sentence and the points are written later than the reports, and can say what no report did.
  if (place.public && [one.title, one.sentence, ...points.map(({ what }) => what)].some(isHole)) return { ok: false, why: HOLE }
  const title = washed(one.title, hide, 200), sentence = washed(one.sentence, hide, 400), found = [...new Set([...title.found, ...sentence.found])]
  if (place.public && found.length) return { ok: false, why: `Strangers can read that place, and its title or its sentence names ${found.slice(0, 3).join(", ")}. Write them so that everybody may read them.` }
  // Nobody can write the points anew: they are what was agreed. So those that name something are left out, and that is said.
  const told = points.map(({ what }) => washed(what, hide, 300)).filter(point => !place.public || !point.found.length), left = points.length - told.length
  return {
    ok: true, title: title.text || "An improvement", sentence: sentence.text, state: one.state, says: one.state === "better" && proof?.verdict === "better" && proof.numbers?.after ? "Better, measured before and after."
      // Only a goal proves something. What a person said or the team was told is no more than that.
      : one.state === "watching" && proof?.how !== "goal" ? "It is watched to see whether it comes back." : SAYS[one.state],
    proof: !proven ? [] : proof.how === "goal"
      ? [`Proven on ${day(proof.at)}: ${count(proof.points.length, "point")}.`, ...told.map(point => point.text), ...(left ? [`${upper(count(left, "more point"))} ${left === 1 ? "is" : "are"} not told here.`] : [])]
      : [proof.how === "said" ? `Said to be repaired on ${day(proof.at)}. The factory has not proven it.` : `The team works differently since ${day(proof.at)}.`],
    // Strangers can only open a change that is on the main branch there.
    revision: proven && proof.onMain ? proof.revision : null,
    mayClose: proven && proof.how === "goal" && (proof.onMain || proof.usedBy !== null),
  }
}
