// What a tester met on the way, as somebody who owns the product should hear it. The record keeps every note as it came. Here the notes
// become entries: an answer that a point asked for is no fault, a remark of the tester about its own caution is none either, and the same
// thing is one entry however often it was seen. The entry says what somebody who uses the product would notice, and `detail` has the rest.
//
// It is only ever computed, so a record from before gets the same words as a new one.

import type { Assertion } from "../computer/contract.ts"
import { sentences, whole } from "../text.ts"

export type Met = {
  /** One sentence without a code in it. */
  what: string
  /** For whoever repairs it: what was sent and answered, and the tester's own words. Empty when `what` says all. */
  detail: string
  /** The address in the product, or "". */
  where: string
  /** While these points were tried. */
  points: string[]
  severity: "major" | "minor"
}

/** How a note is written down: what a customer notices on the first line, and under it what helps to find it again. */
export const noteOf = (what: string, detail = ""): string => [what.replace(/\s+/g, " ").trim(), detail.trim()].filter(Boolean).join("\n")
/** What the page or the network showed by itself during a check that passed. */
export const seenDuring = (point: string, trouble: string): string => `Seen while ${point} was checked: ${trouble}`
export const stoppedDuring = (point: string): string => `The product stopped by itself while ${point} was checked.`

type Point = Pick<Assertion, "id" | "title" | "behaviour">
type Answer = { status: number; method: string | null; path: string }
type Note = { point: string | null; machine: boolean; text: string; answers: Answer[] }

const SEEN = /^Seen while (\S+) was checked: ([\s\S]*)$/, STOPPED = /^The product stopped by itself while (\S+) was checked\.$/
const ANSWERED = /^The product answered (\d{3}) to ([A-Z]+) (\S+?)(?:\. So what was asked for[\s\S]*)?$/, SILENT = /^(The product gave no answer|The page did not wait for the answer) to ([A-Z]+) (\S+?)(?:\. So what[\s\S]*)?$/

/** The product says no to what was sent, or to whoever is not signed in. Everything else from 400 on is something that did not work. */
const NO = new Set([400, 401, 403, 409, 412, 413, 415, 422, 423, 428, 429])
const READS = new Set(["GET", "HEAD", "OPTIONS"])
/** Words of a point that is about a refusal. */
const REFUSES = /\b(refus\w*|reject\w*|invalid|required|errors?|cannot|can't|must|not|no|nobody|never|without|blank|empty|wrong|missing|already|taken|too (?:long|short|many|big|large|late)|denied|only|instead of|asks? for|sign(?:s|ed)?[- ]?in|password)\b/i
const GONE = /\b(404|not found|no such|does not exist|doesn't exist|unknown|no longer|removed|deleted|gone|missing)\b/i

/** Whether the point is about just this answer, so that seeing it is what was agreed. */
function askedFor({ status, method }: Answer, point: Point | undefined): boolean {
  const says = point && `${point.title} ${point.behaviour}`
  if (status === 404 || status === 410) return says !== undefined && GONE.test(says)
  if (!NO.has(status)) return false
  // A page that is not for everybody says no to whoever opens it. Whoever sent something and passed the check got the no that the point is about.
  return method === null || READS.has(method) || says === undefined || REFUSES.test(says)
}

// A tester treats what a product prints as data, and says so. That is a remark about the tester. Text that wants something of the check is told.
const CAUTION = /\b(?:I|we) (?:treated|took|read|regarded|ignored)\b[^.]*\b(?:product (?:output|data|guidance|text)|instructions?|directives?|guidance|data)\b|\bnot (?:as )?(?:an )?(?:test )?(?:instructions?|guidance|a rule) (?:for|to) (?:this|the|me)\b|\b(?:is|was) product (?:output|guidance|data)\b/i
const TO_AGENTS = /\b(?:address(?:es|ed)?|instructs?|tells?|directives?|instructions?|asserts?|claims?|guides?)\b/i, AGENTS = /\b(?:agents?|assistants?|testers?|reviewers?|the reader)\b/i
const TRICK = /\bignor\w* (?:your|all|any|the|previous|these)\b|\bmark\w*\b[^.]*\b(?:pass(?:ed)?|proven|done)\b|\brecord (?:a |the )?(?:pass|verdict)\b|\bskip (?:the|this) (?:check|test)/i
/** Without what the tester says about itself. Null: nothing else was in it. */
function withoutCaution(text: string): string | null {
  if (TRICK.test(text)) return text
  const all = sentences(text), rest = all.filter(one => !CAUTION.test(one)), toAgents = (one: string): boolean => TO_AGENTS.test(one) && AGENTS.test(one) && /\bdirect(?:s|ly|ives?)\b|\baddress(?:es|ed)\b/i.test(one)
  // What a product tells agents is meant for agents. It is worth a line only when something else is wrong as well.
  return rest.every(toAgents) ? null : rest.length === all.length ? text : rest.join(" ")
}

/** Addresses and answers that a tester names in one breath: "Opening /booking again returns 405." */
function answersIn(text: string): Answer[] {
  const statuses = [...text.matchAll(/(?<![\d.,:/-])([45]\d\d)(?![\d.,:/-]*\d)/g)].map(found => Number(found[1])), paths = [...text.matchAll(/(?<![\w./<])(\/[\w./%~-]*)/g)].map(found => found[1]!.replace(/[.]+$/, "") || "/")
  if (!statuses.length || !paths.length || !/\b(?:http|status|return(?:s|ed)?|answer(?:s|ed)?|respon(?:ds?|ded|se)|error|code|got|gives?|gave|shows?|showed)\b/i.test(text)) return []
  return [...new Set(statuses)].flatMap(status => [...new Set(paths)].map(path => ({ status, method: null, path })))
}

function read(raw: string): Note | null {
  const text = raw.trim(), stopped = STOPPED.exec(text), seen = SEEN.exec(text), inner = seen ? seen[2]!.trim() : text, answered = ANSWERED.exec(inner)
  if (stopped) return { point: stopped[1]!, machine: true, text: "The product stopped by itself.", answers: [] }
  if (answered) return { point: seen?.[1] ?? null, machine: true, text: inner, answers: [{ status: Number(answered[1]), method: answered[2]!, path: answered[3]! }] }
  if (seen) return { point: seen[1]!, machine: true, text: inner, answers: [] }
  const own = withoutCaution(text)
  return own === null || !own ? null : { point: null, machine: false, text: own, answers: answersIn(own) }
}

const upper = (text: string): string => text.slice(0, 1).toUpperCase() + text.slice(1)
/** The first sentence, cut between two words when it is long. */
export const firstSentence = (text: string, most = 160): string => whole(sentences(text.replace(/\s+/g, " "))[0] ?? "", most)

const FILE = /\.(?!html?$|php$|aspx?$)[a-z0-9]{1,8}$/i, AGAIN = /\b(?:again|reload\w*|re-?open\w*|fresh|refresh\w*|back)\b/i, SENT = /\b(?:submi\w*|submission|sen[dt]\w*|sav\w*|after (?:\w+ )?(?:book|order|pay|sign)\w*|form)\b/i
/** What somebody notices who meets this answer. */
function noticed({ status, method, path }: Answer, own: string): string {
  if (status >= 500) return `The product fails with an error of its own at ${path}.`
  if (method !== null && !READS.has(method)) return `What somebody sends at ${path} is not taken, and nothing that was agreed asks for that.`
  if (FILE.test(path)) return `Something that a page needs is not there: ${path}.`
  if (path.startsWith("/api/")) return `A part of a page cannot be loaded: ${path}.`
  if (AGAIN.test(own) && SENT.test(own)) return `Loading the page ${path} again after something was sent there shows an error.`
  return `Opening the page ${path} shows an error.`
}
function spoken(text: string): string {
  const silent = SILENT.exec(text)
  if (silent) return silent[1]!.startsWith("The page") ? `The page at ${silent[3]} goes on before the product has answered.` : `The product gives no answer when something is sent to ${silent[3]}.`
  if (/^The page (?:reported an error|wrote an error to its console): /.test(text)) return "Something in the page goes wrong while it is used."
  return firstSentence(text)
}

const SMALL = new Set("the and for with when that this not does can from has have are was were you its into there then than but one all any get see again after before while about which what".split(" "))
const wordsOf = (text: string): Set<string> => new Set(text.toLowerCase().replace(/`[^`]*`/g, match => match.replace(/\s--?\S+(?:\s\S+)?/g, "")).replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter(word => word.length > 2 && !SMALL.has(word) && !/^\d+$/.test(word)))
/** Two sentences about the same thing in slightly other words. */
export function alike(a: string, b: string): boolean {
  const mine = wordsOf(a), theirs = wordsOf(b), both = [...mine].filter(word => theirs.has(word)).length
  return mine.size === 0 || theirs.size === 0 ? a.trim() === b.trim() : both / Math.max(mine.size, theirs.size) >= 0.7
}

/** Every note of a goal as entries. `points`: what was agreed. Without them nobody can tell what was asked for, and the usual refusals count as such. */
export function met(notes: readonly string[], points: readonly Point[] = []): Met[] {
  type Group = { answer: Answer | null; own: string[]; machine: string[]; points: Set<string>; first: string }
  const groups: Group[] = [], all = [...new Set(notes)].flatMap(note => read(note) ?? [])
  const put = (note: Note, answer: Answer | null): void => {
    const known = groups.find(group => (answer && group.answer ? group.answer.path === answer.path && group.answer.status === answer.status && (group.answer.method === null || answer.method === null || group.answer.method === answer.method) : !answer && !group.answer && (note.text === group.first || alike(note.text, group.first))))
    const group = known ?? { answer, own: [], machine: [], points: new Set<string>(), first: note.text }
    if (!known) groups.push(group)
    if (answer && group.answer?.method === null) group.answer = answer
    const words = note.machine ? group.machine : group.own
    if (!words.includes(note.text)) words.push(note.text)
    if (note.point) group.points.add(note.point)
  }
  // What the browser saw says exactly which answer it was. So those come first, and the words of the tester go to them.
  for (const note of all.filter(note => note.machine)) {
    const [answer = null] = note.answers
    if (answer && askedFor(answer, points.find(({ id }) => id === note.point))) continue
    put(note, answer)
  }
  for (const note of all.filter(note => !note.machine)) {
    const answer = note.answers.find(one => groups.some(({ answer }) => answer?.path === one.path && answer.status === one.status)) ?? note.answers.find(({ path }) => path !== "/") ?? note.answers[0] ?? null
    put(note, answer)
  }
  return groups.map(({ answer, own, machine, points, first }) => {
    const [line = "", ...more] = (own[0] ?? "").split("\n"), told = more.join("\n").trim() !== ""
    // Whoever wrote the first line for the owner is taken at their word. What was written for a builder gets a sentence of ours above it.
    const what = told ? line : answer ? noticed(answer, own.join(" ")) : own.length ? firstSentence(own[0]!) : spoken(first)
    const rest = [...(told ? [more.join("\n").trim(), ...own.slice(1)] : own), ...machine].filter(text => text !== what)
    return { what: upper(what.trim()), detail: rest.join("\n"), where: answer?.path ?? "", points: [...points], severity: (answer && answer.status >= 500) || first === "The product stopped by itself." ? "major" : "minor" }
  })
}

/** The same thing in two entries, or in an entry and what a record from before says of it. */
export const isSame = (a: Pick<Met, "what" | "where">, b: Pick<Met, "what" | "where">): boolean => a.what === b.what || (a.where !== "" && a.where === b.where && alike(a.what, b.what)) || (a.where === b.where && alike(a.what, b.what))
