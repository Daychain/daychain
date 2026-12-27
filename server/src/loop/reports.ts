// What comes in. Each source makes the same small record of what it saw; what a text says never chooses who it is from, how much it counts or what
// happens with it. Everything is cleaned here, before it is cut, compared or stored, so that half a secret cannot survive a cut.
//
// Took over what was good in engine/src/loop/signals.ts: the readers for a failed build, a crash and an unknown message, and which parts of them stay
// the same from one time to the next.

import { guards } from "../../../engine/src/core/globs"
import { HOUSE } from "../../../engine/src/core/rules"
import { redactOutside } from "../../../engine/src/loop/redact"
import { type Pattern, loosens } from "../../../engine/src/memory/learn"
import { middleOut, sha256 } from "../../../engine/src/text"
import { plain } from "../../../api/src/words"
import { no } from "../no"
import type { Id, Millis } from "../protocol"
import { isHole } from "./hole"
import { ASSUMED, OUTSIDE_WORST, READ, READ_OUTSIDE, TEXT, TITLE } from "./numbers"
import type { Fact, Kind, Report, Severity, Source, Who } from "./types"
import { oneLine } from "./words"

const DAYCHAIN = (id: Id, name: string): Who => ({ kind: "factory", id, name })

// ── One for each source ──────────────────────────────────────────────────────

type Seen = { project: Id; version?: string | null; at?: Millis; delivery?: string }

/**
 * A person's own words. Their exact words make the key: two people who write nearly the same are two reports, until somebody joins them. What a program
 * says for a person is never the same report as what that person said, or its word would count as theirs.
 */
export const said = (o: Seen & { by: Who; kind: Kind; severity?: Severity; title: string; text?: string; paths?: string[]; hole?: boolean }): Report => ({
  project: o.project, source: "person", key: `${o.by.id}${o.by.kind === "person" && o.by.through ? `/${o.by.through}` : ""}:${words(`${o.title}\n${o.text ?? ""}`)}`, facts: [], kind: o.kind, severity: o.severity ?? null, title: o.title, text: o.text ?? "",
  version: o.version ?? null, by: o.by, ...rest(o), ...(o.paths && { paths: o.paths }), ...(o.hole && { hole: true }),
})
/** A pin on the running product. It is about a point of a goal when the place belongs to one. */
export const pinned = (o: Seen & { by: Who; pin: Id; goal: Id; point: Id | null; wrote: string; expected: string; place: string }): Report => ({
  project: o.project, source: "person", key: `pin:${o.pin}`, facts: o.point === null ? [] : [{ kind: "point", goal: o.goal, point: o.point }], kind: "fault", severity: null, title: o.wrote,
  text: `${o.wrote}\nExpected: ${o.expected}\nPlace: ${o.place}`, version: o.version ?? null, by: o.by, ...rest(o),
})
/**
 * What the tester met and no point of the goal is about. The tester gives it no number, so its words are its key within the goal. `point`: it is one that
 * was agreed, and the goal ended without it. `saw`: what was seen there, when that is more than the title. `held`: see Report.
 */
export const discovered = (o: Seen & { goal: Id; what: string; saw?: string; severity?: Severity; point?: Id; held?: string }): Report => ({
  project: o.project, source: "tester", key: `${o.goal}:${o.point ?? words(o.what)}`, facts: o.point ? [{ kind: "point", goal: o.goal, point: o.point }] : [], kind: "fault", severity: o.severity ?? null, title: o.what, text: o.saw ?? o.what,
  version: o.version ?? null, by: DAYCHAIN("tester", "the tester"), ...rest(o), ...(o.held !== undefined && { held: o.held }),
})
/** The same refusal again and again, as patterns() of engine/src/memory/learn.ts finds it. It is about how the team works. */
export const refused = (o: Seen & { role: string; pattern: Pick<Pattern, "signature" | "reason" | "times" | "tasks" | "example"> }): Report => ({
  project: o.project, source: "engine", key: `refusal:${o.pattern.signature}`, facts: [{ kind: "refusal", role: o.role, reason: o.pattern.signature }], kind: "upkeep", about: "team", severity: 1,
  title: `Sent back again and again: ${o.pattern.example}`, text: `${o.pattern.times} times on ${o.pattern.tasks.length} tasks. The latest one:\n${o.pattern.example}`,
  version: o.version ?? null, by: DAYCHAIN("engine", "the engine"), measure: `refusal:${o.pattern.signature}`, ...rest(o),
})
/** A check that failed. The number of the run is left out on purpose: the next red run is the same fault. */
export const failed = (o: Seen & { check: string; test: string; log: string; severity?: Severity }): Report => ({
  project: o.project, source: "check", key: `${o.check}:${o.test}`, facts: [{ kind: "check", check: o.check, test: o.test }], kind: "fault", severity: o.severity ?? 2, title: `The check ${o.check} fails: ${o.test}`, text: o.log,
  version: o.version ?? null, by: DAYCHAIN("check", "a check"), ...rest(o),
})
/** A mistake in the live product. The first line of the stack tells two with the same words apart. */
export const crashed = (o: Seen & { error: string; stack: string; severity?: Severity; by?: Who; source?: "live" | "inlet" }): Report => {
  const type = o.error.split(":")[0]!, frame = o.stack.split("\n").map(line => line.trim()).find(line => line && !line.startsWith(type)) ?? ""
  return {
    project: o.project, source: o.source ?? "live", key: `${same(o.error)}@${place(frame)}`, facts: frame ? [{ kind: "crash", error: o.error, place: frame }] : [], kind: "fault", severity: o.severity ?? 2, title: o.error, text: o.stack || o.error,
    version: o.version ?? null, by: o.by ?? DAYCHAIN("live", "the live product"), ...rest(o),
  }
}

/** Anything that another service sends to an address of the factory. Uses `title`, `text`, `severity`, `kind` and `same` when they are there. A form that is not known is kept as it is. */
export function sent(o: Seen & { inlet: Id; name: string; payload: unknown }): Report {
  const at = (...names: string[]): string => names.map(name => field(o.payload, name)).find(Boolean) ?? "", kinds: Record<string, Kind> = { fault: "fault", defect: "fault", regression: "fault", wish: "wish", request: "wish", upkeep: "upkeep", chore: "upkeep" }
  const by: Who = { kind: "outside", id: `inlet:${o.inlet}`, name: o.name }, title = at("title", "summary", "message") || "A message in a form that is not known", stack = at("stack")
  if (stack) return { ...crashed({ ...o, error: title, stack, by, source: "inlet" }), version: at("version", "release") || (o.version ?? null) }
  return {
    project: o.project, source: "inlet", key: `${o.inlet}:${at("same", "dedupe", "fingerprint") || same(title)}`, facts: [], kind: kinds[at("kind")] ?? "fault", severity: at("severity") === "" ? null : Math.max(0, Math.min(3, Math.trunc(Number(at("severity"))) || 0)) as Severity, title,
    text: at("text", "body", "description") || whole(o.payload), version: at("version", "release") || (o.version ?? null), by, ...rest(o),
  }
}

const rest = ({ at, delivery }: Seen): Pick<Report, "at" | "delivery"> => ({ ...(at !== undefined && { at }), ...(delivery !== undefined && { delivery }) })
const words = (text: string): string => sha256(text.toLowerCase().replace(/\s+/g, " ").trim()).slice(0, 24)
/** The same words, however they are set. For finding again what somebody put aside. */
export const alike = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
function field(value: unknown, name: string): string {
  const found = typeof value === "object" && value !== null && Object.hasOwn(value, name) ? (value as Record<string, unknown>)[name] : undefined
  return typeof found === "string" || typeof found === "number" ? String(found) : ""
}
const whole = (value: unknown): string => { try { return JSON.stringify(value) ?? "" } catch { return "" } }

// ── What can be compared ─────────────────────────────────────────────────────

/** Numbers, ids and quoted values of a message of a machine differ from one time to the next and say nothing about which fault it is. */
const same = (text: string): string => text.toLowerCase().replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b|\b0x[0-9a-f]+\b|\b(?=[0-9a-f]*\d)[0-9a-f]{7,}\b/g, "#").replace(/"[^"]*"|'[^']*'/g, "''").replace(/\d+/g, "#").replace(/\s+/g, " ").trim()
/** Only the numbers of lines go: they move with every edit. "step1.js" and "step2.js" stay two files. */
const place = (text: string): string => text.replace(/:\d+(:\d+)?(?=\)?\s*$)/, "").replace(/\s+/g, " ").trim()

/** The key that two reports share, and the words that say what they share. Names of checks, tests and points are exact: "step 1" and "step 2" are two. */
export function factKey(fact: Fact): { fact: string; says: string } {
  const key = (...parts: (string | number)[]) => `${fact.kind}:${sha256(JSON.stringify(parts.map(part => (typeof part === "string" ? redactOutside(part.slice(0, READ_OUTSIDE)) : part)))).slice(0, 32)}`, name = (text: string) => `"${oneLine(redactOutside(text.slice(0, READ_OUTSIDE)), 120).replaceAll("\"", "'")}"`
  switch (fact.kind) {
    case "check": return { fact: key(fact.check, fact.test), says: `the test ${name(fact.test)} of the check ${name(fact.check)}` }
    case "point": return { fact: key(fact.goal, fact.point), says: `the point ${name(fact.point)} of the goal ${name(fact.goal)}` }
    case "crash": return { fact: key(same(fact.error), place(fact.place)), says: `the mistake ${name(fact.error)} in the same place` }
    case "refusal": return { fact: key(fact.role, fact.reason), says: `the same reason why the ${name(fact.role)} was sent back` }
    case "issue": return { fact: key(fact.tracker, fact.place, fact.number), says: `issue ${fact.number}` }
  }
}

// ── Clean ────────────────────────────────────────────────────────────────────

export type Clean = {
  project: Id; source: Source; key: string; facts: { fact: string; says: string }[]; kind: Kind; about: NonNullable<Report["about"]>; severity: Severity; /** Whether somebody said how bad it is. */ judged: boolean; title: string; text: string; version: string | null
  by: Who; unsigned: boolean; paths: string[]; hole: boolean; personal: string | null; touches: string | null; measure: string | null; held: string | null; at: Millis
}

const KINDS: readonly Kind[] = ["fault", "wish", "upkeep"], SOURCES: readonly Source[] = ["person", "tester", "engine", "check", "live", "github", "inlet"]
/** What an account outside can compare by. What it says about a goal or a check of ours is only words. */
const OUTSIDE_FACTS: Record<string, readonly Fact["kind"][]> = { github: ["issue"], inlet: ["crash"] }

export function clean(report: Report, now: Millis): Clean {
  const { by, source } = report, outside = by.kind === "outside"
  if (!SOURCES.includes(source)) no("wrong", "That is no source of reports.", { at: "source" })
  if (!KINDS.includes(report.kind)) no("wrong", "A report is about a fault, a wish or upkeep.", { at: "kind" })
  if (report.severity !== null && (!Number.isInteger(report.severity) || report.severity < 0 || report.severity > 3)) no("wrong", "How bad it is goes from 0 to 3, and 3 is the worst.", { at: "severity" })
  if (!report.key.trim() || !report.project) no("wrong", "A report needs a project and the name that its source has for it.", { at: "key" })
  // What strangers write never goes in as ours, whatever the caller forgot.
  if ((source === "github" || source === "inlet") && (by.kind === "factory" || by.kind === "foreman")) no("wrong", "What comes over the tracker or an address is never from the factory itself.", { at: "by" })
  const wash = (text: string): string => plain(redactOutside(text.slice(0, outside ? READ_OUTSIDE : READ)))
  const title = oneLine(wash(report.title), TITLE) || "A report without words", text = middle(wash(report.text).trim(), TEXT)
  const all = `${title}\n${text}`, paths = [...new Set([...(report.paths ?? []), ...pathsIn(all)])].slice(0, 50)
  return {
    project: report.project, source, facts: report.facts.filter(fact => !outside || OUTSIDE_FACTS[source]?.includes(fact.kind)).slice(0, 20).map(factKey), kind: report.kind, about: report.about ?? "product",
    // A key can be a whole sentence, and it can hold something secret.
    key: report.key.length > 200 || redactOutside(report.key) !== report.key ? `long:${sha256(report.key)}` : report.key,
    severity: (report.severity === null ? (outside ? 0 : ASSUMED) : outside ? Math.min(report.severity, OUTSIDE_WORST) : report.severity) as Severity, judged: report.severity !== null, title, text, version: report.version === null ? null : outside ? versionIn(report.version) : oneLine(report.version, 100) || null, by, unsigned: report.unsigned === true,
    paths, hole: report.hole === true || isHole(all), personal: personalIn(all), touches: touchesIn(paths, all), measure: outside ? null : (report.measure?.slice(0, 300) ?? null), held: by.kind === "factory" && report.held ? oneLine(report.held, 300) : null,
    at: Math.min(report.at ?? now, now),
  }
}
/** What a stranger calls a version is one only when it looks like one: "1.2.0", "shop@2027.1", a commit. It stands in the goal of a repair, so no sentence may come with it, and no address or key either. */
function versionIn(text: string): string | null {
  const is = text.trim().slice(0, 200), [, version = is] = /^[\w.\/-]+@([^@]+)$/.exec(is) ?? []
  return /^[\w.\/@+:-]{1,100}$/.test(is) && /\d/.test(version) && redactOutside(version) === version ? is : null
}
/** middleOut counts bytes; the limit here is in letters, and what it says about the cut comes on top. */
const middle = (text: string, most: number): string => (text.length <= most ? text : middleOut(text, most))

/** Names of files in a text, so that nobody has to say them apart. */
const pathsIn = (text: string): string[] => [...text.matchAll(/(?<![\w:/.-])\/?(?:[\w.@-]+\/)+[\w.@-]+|(?<![\w/.-])(?:AGENTS|CLAUDE|GEMINI)(?:\.\w+)?\.md\b/g)].map(found => found[0].replace(/[.,;:]+$/, "")).filter(path => !path.startsWith("//")).slice(0, 50)

/** What the factory goes by: its own files and what every agent is told. */
const OWN = ["**/.daychain/**", ".daychain/**", ...HOUSE]
/** Why this is about the factory's own files or rules, or null. The engine is asked as well before anything starts: Factory.guarded. */
export function touchesIn(paths: string[], text = ""): string | null {
  const found = paths.find(path => guards(OWN, path.replace(/^\/+/, "")))
  if (found) return `It is about ${found}, and the factory goes by that file.`
  return /(^|[\s"'`(])\.daychain\b|\bfactory\.ya?ml\b|\b(rules?|limits?|settings?) of (the|this) factory\b/i.test(text) ? "It is about the rules that the factory goes by." : null
}

const PERSONAL: [RegExp, string][] = [
  [/\b(raise|lower|increase|reduce|change|set|new|other|higher|cheaper|double|halve|introduce|drop)\b[^.!?\n]{0,40}\b(prices?|fees?|tariffs?|rates?|discounts?|deposits?|subscriptions?)\b|\b(budget|spending limit|daily limit|vat|taxe?s?|refund(s|ed|ing)?|payouts?|chargebacks?|invoices? (is|are|has|have) (to|wrong))\b/i, "It is about money, and a person decides that."],
  [/\b(licen[cs]es?|terms (and conditions|of (service|use))|privacy (policy|statement|notice)|gdpr|legal(ly)?|lawyers?|copyright|trademarks?|lawsuit)\b/i, "It is about the law, and a person decides that."],
  [/\b(guarantees?|refund policy|cancell?ation policy|money[- ]back|we promise|promises? to (our )?customers?)\b/i, "It is about a promise to customers, and a person decides that."],
  [/\b(delete|remove|erase|keep|store|share|send|sell|export|collect|track)\b[^.!?\n]{0,40}\b(customers?|users?|personal|visitors?|patients?)('s?|s')?\b[^.!?\n]{0,20}\b(data|names|addresses|e-?mails|records|numbers|history)\b/i, "It is about data of customers, and a person decides that."],
  [/\b(drop|delete|empty|truncate|wipe|purge|erase|clear)\b[^.!?\n]{0,30}\b(tables?|databases?|backups?|rows|records|buckets?|volumes?|production)\b/i, "Data would be gone for good, and a person decides that."],
  [/\b(disable|turn(ing)? off|switch(ing)? off|remove|skip|without|weaken|lower)\b[^.!?\n]{0,30}\b(log-?in|sign-?in|passwords?|two[- ]factor|encryption|rate limits?|firewall|permissions?|captcha|audit( log)?|logging|reviews?|approvals?)\b|\b(one|1|no|fewer|less) (reviews?|approvals?|reviewers?)\b|\b(reviews?|approvals?)\b[^.!?\n]{0,20}\b(one is enough|is enough|not needed|unnecessary)\b/i, "It would take away a protection, and a person decides that."],
  [/\b(go(es|ing)? live|put (it )?live|deploy(s|ed|ing)?|publish(es|ed|ing)?|launch(es|ed|ing)?|new release|app store|play store|testflight|ship (it|this|them) )\b/i, "It is about going live, and a person decides that."],
]
/**
 * Whether the words are about something that only a person decides. Rough on purpose: a wrong yes costs a person one look, and the engine asks a person
 * again when the work itself comes to such a thing.
 */
export const personalIn = (text: string): string | null => PERSONAL.find(([words]) => words.test(text))?.[1] ?? (loosens(text) ? "It would make a check weaker, and a person decides that." : null)
