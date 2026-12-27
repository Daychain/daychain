// How an answer of the factory is read: what each part is called, what a person wants to see, and what only somebody wants who
// looks closer: ids, versions, models and what it cost.

import { nameOf, target, type JsonSchema, type Name } from "../../../api/operations"
import { areaOf, isKnown, operation } from "./book"
import { answerName, loose } from "./names"
import { sayOf } from "./sentences"
import { at } from "./things"

/** What a part of an answer is called. What is not here is read as it is. */
const PARTS: Record<string, string> = {
  about: "About", accept: "When it is right", accepted: "Taken", activity: "Does now", added: "Added", address: "Address", afterRestart: "Counts after the next start", agents: "Colleagues at work", allowedBy: "Allowed by", also: "What else was found", answered: "Answered", asks: "What you are asked",
  assertions: "What will be true", at: "When", attempts: "Tries", back: "Going back", backMinutes: "Goes back by itself after minutes", bad: "How bad it is", before: "Before", behaviour: "What a person would see", below: "Without it", besides: "What else changed", blockedBy: "Waits for", body: "In words", by: "By", bytes: "Size",
  callsPerMinute: "Questions and orders in a minute", carried: "Carried out", cause: "Why it ran", changes: "What is new", checked: "Tried out", class: "What kind of decision", contract: "What was agreed", costs: "What it costs", count: "How often", counts: "How many", created: "Since", data: "The data", decided: "Decided", denied: "Was refused",
  detail: "In words", devices: "Signed out", differences: "What is different now", difficulty: "How hard it is", diskMb: "Disk for its data", does: "What it does", domains: "Addresses", done: "Done", earlier: "Older ones", edited: "Changed", ended: "Until", ends: "Ends", error: "What went wrong", evidence: "What shows it",
  excerpt: "What it says", files: "Files", findings: "What was found", fits: "Can be taken over", fix: "What helps", fixed: "Why it cannot be changed here", fixes: "Who can help", for: "For", found: "What was found", from: "From", frozen: "Agreed on", goals: "Goals", handoffs: "What was handed on", hasFactory: "Brings its own way of working",
  have: "This version", here: "Is here now", holds: "What holds it", hosts: "Where it may go", hoursToMerge: "Hours from goal to done, the middle one", in_progress: "At work", in_review: "Being judged", isDefault: "The usual one", judges: "Who judged it", kind: "What it is", known: "Is known", label: "Name", last: "Last time", lastUsed: "Last used",
  landed: "Share that was finished", leadsTo: "What follows", left: "What stays here", licence: "Licence", likely: "Probably", lines: "One by one", liveUntil: "Goes live by itself until", local: "Runs here", locked: "Cannot be changed here", looked: "Looked at by Daychain", made: "Made", means: "What it means", measured: "Whether it helped",
  memoryMb: "Memory", merges: "Taken into the project", messages: "What was said", mind: "What to mind", minds: "What to mind", ms: "How long", must: "Needed for work", needs: "Who may answer", needsYes: "Needs a yes of an owner", newer: "There is a newer one", newest: "The newest", next: "What happens now", note: "In a line", notes: "What changes",
  now: "Now", observed: "What was seen", ok: "Is well", on: "Switched on", onlyHere: "Lies on the same server", opened: "Opened", options: "What can be chosen", outcome: "How it ended", outside: "What leaves the factory", passed: "Proven", part: "How far", parts: "Parts", picks: "Models, in the order they are tried", problem: "What is wrong", problems: "What is wrong",
  protected: "A weaker value needs a yes", questions: "Questions that wait", quiet: "Quiet", reached: "It is so", reaches: "Addresses it would reach", ready: "Is ready", reason: "Why", refusals: "Why work was sent back", refused: "Sent back", refusedShare: "Share of work that was sent back", removed: "Taken away", reports: "Reports", requires: "What has to prove it",
  result: "What came of it", results: "What came of it", revoked: "Ended", rights: "What it may do", roles: "Kinds of work", rows: "Lines", rule: "How agents may use it", running: "Is running", said: "What went out", same: "They agree", says: "In words", scope: "Where it counts", secrets: "Names of its secrets", sends: "What it sends out", sentence: "What gets better",
  sessions: "Without a known price", set: "Put in", settledBy: "Settled by", severity: "How bad it is", signedOut: "Signed out", signedOutThere: "Signed out there as well", since: "Since", spec: "What it asks for", spend: "Used", started: "Began", status: "State", stopped: "What stopped", summary: "In short", surface: "Where", through: "How it came in", times: "How often",
  todo: "Not begun", told: "Who heard of it", tries: "How often it was tried", triesPerMerge: "Tries for one change", trouble: "What is wrong", undone: "Not reached", unproven: "Not proven", until: "Until", updated: "Last change", url: "Address", usable: "Can be used now", usedBy: "Who uses it", usedToday: "Used today", validation: "The last check of all of it",
  verdict: "What came of it", verdicts: "What came of it", waiting: "Waits for a person", waitsFor: "What it waits for", waitsOn: "Whose turn it is", watched: "What was seen since", weaker: "Weaker than usual", what: "What", where: "Where", who: "Who", whose: "Whose", why: "Why", will: "What it does", working: "At work", works: "Is followed", written: "Was written", you: "You may decide it",
  usd: "At most", used: "Used", usdPerDay: "The most in a day", usdPerGoal: "The most for one goal", goalsPerDay: "Goals in a day", usdPerRun: "The most for one run", runsPerDay: "At most, in a day", cost: "Cost", spent: "Cost so far", budget: "The most it may cost", costPerMerge: "Cost of one change", wasted: "For work that was not used", unpriced: "Without a known price",
  today: "Today", total: "So far", limit: "The most in a day", dayUsd: "The most in a day", of: "What", name: "Name", title: "Title", text: "In full", state: "State", role: "Role", person: "Person", project: "Project", path: "File", type: "What", key: "Name", source: "From where", tools: "What agents can use",
}
/** Where the usual word would say something else, or stand twice in one answer. By the area and the name of the part. */
const HERE: Readonly<Record<string, string>> = {
  // A card says what can be answered: the short word that is sent, and what it is called.
  "goals.key": "What is sent", "questions.key": "What is sent",
  "improvements.reason": "Why it is in this state", "signals.reason": "Why it is in this state", "issues.reason": "Why it is in this state",
  "improvements.outside": "Reported from outside", "signals.outside": "Reported from outside", "issues.outside": "Reported from outside",
  "improvements.alone": "Beginning by itself", "signals.alone": "Beginning by itself", "issues.alone": "Beginning by itself",
  "improvements.may": "Allowed", "signals.may": "Allowed", "issues.may": "Allowed", "signals.is": "In the list",
  "webhooks.status": "What the other side answered, as a number", "inlets.status": "What it was answered, as a number",
  "inlets.reach": "Why nobody outside gets there", "inlets.how": "What to do at the other service", "inlets.link": "The address with the key in it", "inlets.secret": "The key", "projects.kept": "Why it is not shown", "projects.to": "Where the link leads", "improvements.asked": "Asked since",
  "factory.key": "What proves that it is the same one", "providers.key": "Name of its key in the vault",
}
export const partName = (field: string, name: Name): string => HERE[`${areaOf(name)}.${field}`] ?? (Object.hasOwn(PARTS, field) ? PARTS[field]! : loose(field))

/** What only somebody wants who looks closer. */
const DEEP = new Set(["id", "commit", "digest", "sha256", "content", "version", "tokens", "model", "models", "program", "protocol", "seen", "mark", "offer", "can", "may", "revision", "recorded", "signature", "tls", "request", "context", "cached", "fresh", "effort", "input", "operation", "stage", "exit", "ref", "base", "example", "http", "cron", "trigger", "device", "code"])
/** Names of things that are only ids where they stand alone. */
const IDS = new Set(["project", "goal", "task", "change", "run", "attempt", "thread", "channel", "chat", "message", "proposal", "question", "finding", "release", "replaces", "into", "signal", "comment", "replyTo", "assertion", "goals", "blockedBy", "step", "agent", "automation", "to", "earlier.version"])
/** Something that is only an id, in whatever part it stands: "im_9", "tok_a4354cb9". A word like "in_review" is none. */
const ID = /^[a-z]{2,5}_(?=\w*\d)\w+$/
const MONEY = /^(?:cost|spent|budget|usd|usdPer\w+|\w+Usd|wasted|today|total|costPerMerge|low|high|price|output|spend)$/
/** The areas whose answers are about money, so it stands in front there. */
const ABOUT_MONEY = new Set(["spending", "limits", "breakers", "programs"])

export const isMoney = (field: string, schema: JsonSchema | null): boolean => MONEY.test(field) && (schema === null || ["number", "integer"].includes(typeIn(schema)))
/** Whether a part goes below "For who wants to know more". */
export function isDeep(name: Name, field: string, value: unknown, schema: JsonSchema | null): boolean {
  if (MONEY.test(field) && typeof value === "number") return !ABOUT_MONEY.has(areaOf(name))
  if (field === "spend") return !ABOUT_MONEY.has(areaOf(name))
  if (IDS.has(field)) return typeof value === "string" || typeof value === "number" || (Array.isArray(value) && value.every((each) => typeof each === "string"))
  if ([value].flat().every((each) => typeof each === "string" && ID.test(each)) && value !== null) return true
  // Whether something may be done is a fact, and the names of all that may be done are not.
  if (field === "may" && typeof value === "boolean") return false
  return DEEP.has(field) || (schema !== null && nameOf(schema) === "Price")
}

export const typeIn = (schema: JsonSchema): string => {
  const own = schemaOf(schema)
  return (Array.isArray(own.type) ? own.type.find((each) => each !== "null") : own.type) ?? ""
}
/** The schema itself: without its name, and without "or null". */
export function schemaOf(schema: JsonSchema): JsonSchema {
  const own = target(schema)
  return own.anyOf ? target(own.anyOf.find((each) => each.type !== "null") ?? {}) : own
}
/** The word for a value of a list of values. */
export const wordFor = (name: Name, field: string, value: string): string => answerName(areaOf(name), field, value)

const words = (value: unknown): string => (typeof value === "string" ? value.trim() : "")
/** What a thing in an answer is called, wherever its name stands. */
export function titleIn(item: unknown): string {
  if (typeof item === "string") return item
  // A line of the record. What was done stands there with its name in the catalogue, and that is a sentence too.
  const done = words(at(item, "operation"))
  if (done && whoIn(at(item, "by"))) return isKnown(done) ? sayOf(done) : words(at(item, "target")) || words(at(item, "detail")) || "Something that has no words here"
  for (const path of ["title", "label", "name", "what", "says", "does", "detail", "summary", "text", "body", "excerpt", "note", "url", "path", "of", "type", "operation", "program", "source", "key", "role", "id"]) {
    const found = at(item, path)
    if (words(found)) return words(found)
    if (Array.isArray(found) && words(found[0])) return words(found[0])
  }
  return "Without a name"
}
/** When it was, for the end of a row. */
export function timeOf(item: unknown): number | null {
  for (const path of ["at", "updated", "made", "created", "started", "added", "opened", "since", "seen", "last"]) {
    const found = at(item, path)
    if (typeof found === "number" && found > 1_000_000_000_000) return found
  }
  return null
}
/** Who somebody is: the name, and for whom, when it is a program. */
export function whoIn(value: unknown): string | null {
  const kind = at(value, "kind")
  if (typeof kind !== "string" || !["person", "agent", "program", "factory", "orchestrator", "service"].includes(kind) || typeof at(value, "name") !== "string") return null
  const person = at(value, "for")
  return `${String(at(value, "name"))}${typeof person === "string" && person ? `, for ${person}` : ""}`
}

/** Fields with a value that is shown one time and never again: keys, sign-ins, and links that let somebody in. */
export function onceIn(name: Name, data: unknown): string[] {
  if (operation(name).effect === "reads") return []
  const links = ["invites", "shares", "factory"].includes(areaOf(name)) ? ["code", "link"] : []
  return ["token", "secret", ...links].filter((field) => typeof at(data, field) === "string" && at(data, field) !== "")
}
