// What kind of question it is, and so in which form it is shown and what may be answered. Everything here is read off the
// question itself: its class, its options and the text that its engine writes. What a newer factory asks and this app does
// not know is shown as text, and never gets a button.

import type { Output } from "../calls"

export type Question = Output<"questions.get">
export type Option = Question["options"][number]

/** Why something is for a person and not for the team, by its class. These are all the classes that this app knows. */
const WHY: Record<Question["class"], string> = {
  spend_limit: "You decide this, because it is about money.",
  legal: "You decide this, because it is about law or a licence.",
  promise: "You decide this, because it is a promise to your customers.",
  data_policy: "You decide this, because it is about the data of people.",
  security_lowered: "You decide this, because something is protected less after it.",
  release: "You decide this, because it goes to your customers.",
  direction: "You decide this, because it says where the work goes.",
}
const KINDS: Record<Question["kind"], true> = { question: true, approval: true, limit: true }

/** `may` is false for who can only read it: then it says who decides instead of "you". */
export function whyYours(of: Question, may = true): string {
  const form = formOf(of)
  if (form === "unknown") return ""
  if (form === "work") return "This is about how the work is done. The team could not settle it, so it waits here."
  const who = of.waitsOn.charAt(0).toUpperCase() + of.waitsOn.slice(1)
  return may ? WHY[of.class] : WHY[of.class].replace(/^You decide/, () => `${who} decides`)
}

/** The same in a few words, for a question that is one line of a list. */
const SHORT: Record<Question["class"], string> = {
  spend_limit: "About money",
  legal: "About law or a licence",
  promise: "A promise to your customers",
  data_policy: "About the data of people",
  security_lowered: "Less protection",
  release: "Goes to your customers",
  direction: "Says where the work goes",
}
export function shortOf(of: Question): string {
  const form = formOf(of)
  if (form === "unknown") return "This app does not know such a question yet"
  if (form === "work") return "About how the work is done"
  const agreement = agreementIn(of)
  return agreement ? `${agreement.points.length + agreement.more} points to agree with` : SHORT[of.class]
}

/**
 *   choose     a few answers, each with what follows
 *   agree      a list of what a goal will do, before anything is made
 *   work       it is about how the work is done, whatever it calls itself. The team decides such things, and so does the
 *              service before anybody sees them. One that came through all the same can be answered, because an agent waits
 *              for it, and it says why it stands here
 *   unknown    this app does not know such a question: its text, and no button
 */
export type Form = "choose" | "agree" | "work" | "unknown"

export function formOf(of: Question): Form {
  if (!Object.hasOwn(WHY, of.class) || !Object.hasOwn(KINDS, of.kind)) return "unknown"
  if (agreementIn(of)) return "agree"
  return isAboutWork(of) ? "work" : "choose"
}

/**
 * Code, names of files and numbers of tasks. The service sorts by the same marks (server/src/policy.ts). A question for a
 * person never has them, so one that does is an agent that asks about its own work. What the engine itself asks is meant
 * for a person, also when it names a file that is protected.
 */
const CODE_MARKS = /`|::|\b[\w-]+\.(?:rs|ts|tsx|js|jsx|py|go|java|kt|swift|rb|c|h|cpp|toml|yaml|yml|json|lock|sql)\b|\b[A-Z]{1,3}\d+-\d+/
const isAboutWork = (of: Question): boolean => takesOwnWords(of) && CODE_MARKS.test(of.title)

/**
 * Whether it can be answered in own words alone. What an agent asked can: its options are "a", "b" and so on, and the agent
 * reads the words. What the engine asks for itself cannot: it does one of its options and nothing else, and an answer that
 * is only words would never arrive. The question does not say this, so it is read off the ids of its options.
 */
export const takesOwnWords = (of: Question): boolean => of.options.every(({ id }, i) => id === String.fromCharCode(97 + i) || /^\d+$/.test(id))

/** Whether words go along with this option: "The coder gets your note and tries again". */
export const takesNote = (of: Question, option: Option): boolean => !takesOwnWords(of) && /\byour note\b/i.test(option.leadsTo)

/**
 * The option that the advice names, or null. The question has no field for it, so it is only said when the advice begins with
 * the very words of one option: "Keep it, unless you no longer want the result."
 */
export function advisedIn(of: Question): string | null {
  const said = (of as { advised?: unknown }).advised
  if (typeof said === "string") return of.options.some(({ id }) => id === said) ? said : null
  const plain = (text: string): string => text.toLowerCase().replace(/\s+/g, " ").trim()
  const advice = plain(of.body)
  const named = of.options.filter(({ label }) => {
    const words = plain(label)
    return words !== "" && advice.startsWith(words) && !/[\p{L}\p{N}]/u.test(advice.charAt(words.length))
  })
  return named.length === 1 ? named[0]!.id : null
}

// ── Agreeing with a list ─────────────────────────────────────────────────────

export type Agreement = {
  /** What it will do, point by point. */
  points: string[]
  /** What the wish left open, and how it was read. A person is most likely to see these differently. */
  open: string[]
  /** How many more points there are than those that the question names. */
  more: number
}

const lines = (text: string): string[] => text.split("\n").flatMap((line) => (line.startsWith("- ") ? line.slice(2).trim() : []))

/**
 * The list in the one question that a goal asks before anything is made. The engine writes it as text (askAgreement in
 * engine/src/core/flow.ts). When it is not exactly that, it is an ordinary question with its own text.
 */
export function agreementIn(of: Question): Agreement | null {
  if (of.about?.kind !== "goal" || !of.title.startsWith("Is this what you want: ") || !["yes", "no"].every((id, i) => of.options[i]?.id === id)) return null
  const [first = "", ...rest] = of.body.split("\n")
  if (!first.startsWith("Agree if these ")) return null
  const [before, after] = rest.join("\n").split(/^What it will do:$/m)
  const points = lines(after ?? before ?? "")
  const more = Number(/^and (\d+) more$/.exec(points.at(-1) ?? "")?.[1] ?? 0)
  if (more) points.pop()
  return points.length ? { points, open: after === undefined ? [] : lines(before!), more } : null
}
