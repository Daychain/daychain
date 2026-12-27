// What is read before something can be done. A yes counts for exactly what was seen, so what was seen is shown in the form and
// its mark goes back with the answer. A change of something that is there begins with how it is now, and says which version it saw.

import { useMemo } from "react"
import { operation, type Name } from "../../../api/operations"
import { useCan, useRead } from "../calls"
import type { Got } from "../calls/read"
import { isName } from "../calls/line"
import { at, type Values } from "./things"

export type Shown = { title: string; says: string; lines: string[] }
type Before = {
  read: Name
  /** What it is asked with, by the names of the form. */
  with: readonly string[]
  /** Where the thing itself stands in the answer: a path, or the one of the list with this id. */
  pick?: string | { by: string }
  /** The fields of the form that go back, and where each stands. */
  gives?: Record<string, string>
  /** Where the version stands that goes along as "if". */
  version?: string
  /** When it is needed. Without it: always. */
  when?: (values: Values) => boolean
  /** The words that a yes is about. */
  shows?: (it: unknown) => Shown
  /** How it is now, for a form that changes it: by the field of the form. */
  now?: Record<string, string | ((it: unknown) => unknown)>
  /** What it is asked with stands in a list, at the thing that was chosen. */
  via?: { read: Name; by: string; takes: Record<string, string> }
}

const text = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "")
const lines = (value: unknown, ...paths: string[]): string[] => (Array.isArray(value) ? value.flatMap((each) => (typeof each === "string" ? [each] : [paths.map((path) => text(at(each, path))).filter(Boolean).join(": ")])).filter(Boolean) : [])
const shown = (title: string, says = "", list?: string, ...paths: string[]) => (it: unknown): Shown => ({ title: text(at(it, title)), says: says ? text(at(it, says)) : "", lines: list ? lines(at(it, list), ...paths) : [] })

const QUESTION: Before = { read: "questions.get", with: ["project", "question"], gives: { seen: "seen" }, shows: shown("title", "body") }
const CHANGE: Before = { read: "changes.get", with: ["project", "change"], gives: { seen: "seen" }, shows: (it) => ({ title: text(at(it, "title")), says: "", lines: lines(at(it, "files"), "path") }) }
const RELEASE: Before = { read: "releases.get", with: ["project", "release"], gives: { offer: "offer.id", seen: "offer.seen" }, shows: (it) => ({ title: text(at(it, "release.name")), says: "", lines: [...lines(at(it, "offer.changes")), ...lines(at(it, "offer.minds"))] }) }
const PROPOSAL: Before = { read: "proposals.list", with: ["project"], pick: { by: "proposal" }, gives: { seen: "seen" }, shows: shown("title", "detail") }
/** What strangers will read, word for word. */
const OUTSIDE = (it: unknown): Shown => {
  const example = at(it, "example")
  return { title: text(at(it, "name")), says: at(it, "public") === true ? "Everybody can read this there." : "Whoever may see it there can read this.", lines: lines(at(it, "first"), "title", "text").concat(example ? lines([example], "title", "text") : []) }
}
const PLUGIN: Before = { read: "plugins.look", with: ["project", "source"], gives: { digest: "digest" }, shows: (it) => ({ title: text(at(it, "title")), says: "", lines: [...lines(at(it, "parts"), "says"), ...lines(at(it, "reaches")), ...lines(at(it, "mind"))] }) }

const BEFORE: Partial<Record<Name, Before>> = {
  "contracts.agree": { read: "contracts.get", with: ["project", "goal"], gives: { seen: "digest" }, shows: (it) => ({ title: "", says: "", lines: lines(at(it, "assertions"), "behaviour") }) },
  "plans.approve": { read: "plans.get", with: ["project", "goal"], shows: (it) => ({ title: "", says: "", lines: lines(at(it, "tasks"), "spec.title") }) },
  "changes.approve": CHANGE,
  "changes.send_back": CHANGE,
  "merges.approve": CHANGE,
  "releases.go_live": RELEASE,
  "releases.refuse": RELEASE,
  "questions.answer": QUESTION,
  "questions.correct": QUESTION,
  "proposals.confirm": PROPOSAL,
  "proposals.dismiss": PROPOSAL,
  "approvals.give": { read: "approvals.get", with: ["project"], gives: { seen: "digest" }, shows: (it) => ({ title: "", says: "", lines: (Array.isArray(at(it, "asks")) ? (at(it, "asks") as unknown[]) : []).flatMap((each) => [...lines(at(each, "says")), text(at(each, "why"))].filter(Boolean)) }) },
  "issues.create": { read: "issues.preview", with: ["project", "improvement"], gives: { seen: "seen" }, shows: OUTSIDE },
  "issues.switch": { read: "issues.preview", with: ["project", "what"], when: ({ on, what }) => on === true && what !== "reads", gives: { seen: "seen" }, shows: OUTSIDE },
  "asks.settle": { read: "asks.get", with: ["ask"], gives: { seen: "seen" }, shows: shown("words", "", "does") },
  "wishes.settle": { read: "wishes.list", with: ["project"], pick: { by: "wish" }, gives: { seen: "made.seen" }, shows: shown("title", "made.says") },
  "plugins.install": PLUGIN,
  "plugins.update": { ...PLUGIN, via: { read: "plugins.list", by: "plugin", takes: { source: "source" } } },
  "goals.change": { read: "goals.get", with: ["project", "goal"], pick: "goal", version: "version", now: { title: "title", text: "text", budgetUsd: "budget" } },
  "goals.finish": { read: "goals.get", with: ["project", "goal"], pick: "goal", version: "version", shows: shown("title", "text") },
  "tasks.change": { read: "tasks.get", with: ["project", "task"], version: "task.version", now: { spec: "spec" } },
  "places.change": { read: "places.get", with: ["project", "place"], version: "version", now: { memoryMb: "memoryMb", diskMb: "diskMb", settings: "settings" } },
  "parts.change": { read: "parts.get", with: ["project", "kind", "name"], version: "version", now: { text: "text" } },
  "settings.set": { read: "settings.get", with: ["project", "key"], shows: (it) => ({ title: "", says: text(at(it, "setting.about")), lines: [] }), now: { value: "setting.value" } },
  "automations.change": { read: "automations.list", with: ["project"], pick: { by: "automation" }, version: "version", now: { name: "name", what: "does.what", usdPerRun: "limits.usdPerRun", runsPerDay: "limits.runsPerDay" } },
  "improvements.edit": { read: "improvements.get", with: ["project", "improvement"], pick: "improvement", version: "version", now: { title: "title", sentence: "sentence", kind: "kind", severity: "severity" } },
  "improvements.set": { read: "improvements.settings", with: ["project"], now: { way: "way", daychain: "daychain" } },
  "programs.change": { read: "programs.get", with: ["program"], now: { grant: "grant" } },
  "webhooks.change": { read: "webhooks.list", with: [], pick: { by: "webhook" }, now: { url: "url", types: "types" } },
  "chats.change": { read: "chats.list", with: ["project"], pick: { by: "chat" }, now: { title: "title", shared: "shared" } },
  "channels.change": { read: "channels.list", with: ["project"], pick: { by: "channel" }, now: { name: "name", about: "about" } },
  "secrets.change": { read: "secrets.list", with: ["project"], pick: { by: "name" }, now: { about: "about", hosts: "hosts", ends: "ends" } },
  "limits.set": { read: "limits.get", with: ["project"], now: { dayUsd: (it) => at((at(it, "lines") as unknown[] | undefined)?.find((each) => at(each, "of") === "day"), "usd") ?? undefined } },
}
/** The operations that need what is read here to be sent at all. For the test that holds it against the catalogue. */
export const beforeOf = (name: Name): Before | null => BEFORE[name] ?? null

export type Read = {
  got: Got<unknown>
  /** The fields that go along by themselves. */
  gives: Values
  version: string | null
  shown: Shown | null
  /** How it is now. */
  now: Values
}
const NOTHING: Read = { got: { is: "loading", data: null }, gives: {}, version: null, shown: null, now: {} }

/** The thing with this id or this name, in the answer of a list. */
const oneOf = (data: unknown, id: unknown): unknown => {
  const items = at(data, "items")
  return id !== undefined && Array.isArray(items) ? items.find((each) => at(each, "id") === id || at(each, "name") === id) : undefined
}

/** What stands in an answer that was read before, by the names of the form. */
export function readOut(before: Before, values: Values, data: unknown): Omit<Read, "got"> {
  const { pick } = before
  const it = pick === undefined ? data : typeof pick === "string" ? at(data, pick) : oneOf(data, values[pick.by])
  const out = (from: Before["now"] = {}): Values => Object.fromEntries(Object.entries(from).flatMap(([field, path]) => {
    const value = typeof path === "string" ? at(it, path) : path(it)
    return value === undefined ? [] : [[field, value]]
  }))
  const said = before.shows && it !== undefined ? before.shows(it) : null
  return {
    gives: out(before.gives),
    version: before.version ? text(at(it, before.version)) || null : null,
    shown: said && (said.title || said.says || said.lines.length) ? said : null,
    now: out(before.now),
  }
}

/** Asks one of the reads above, when the factory has it and everything that it needs is chosen. */
function useAsked(read: Name | null, values: Values, fields: readonly string[]): Got<unknown> | null {
  const project = typeof values.project === "string" && values.project ? values.project : undefined
  const known = read && isName(read) ? read : null
  const can = useCan((known ?? "me.get") as "me.get", known && fields.includes("project") ? project : undefined)
  const given = fields.filter((field) => values[field] !== undefined && values[field] !== "")
  const ready = known !== null && can !== "no" && (operation(known).in.required ?? []).every((field) => given.includes(field))
  const input = ready ? Object.fromEntries(given.map((field) => [field, values[field]])) : null
  const got = useRead((known ?? "me.get") as "me.get", input as Record<string, never> | null) as Got<unknown>
  return ready ? got : null
}

/** Reads what a form has to show or to send along. Null: this operation needs nothing before it, or a field that it needs is not chosen yet. */
export function useBefore(name: Name, values: Values): Read | null {
  const mine = beforeOf(name)
  const before = mine?.when && !mine.when(values) ? null : mine
  const via = before?.via
  const list = useAsked(via?.read ?? null, values, ["project"])
  const taken = via && list?.data ? Object.fromEntries(Object.entries(via.takes).map(([field, path]) => [field, at(oneOf(list.data, values[via.by]), path)])) : {}
  const all = { ...values, ...taken }
  const got = useAsked(before?.read ?? null, all, before?.with ?? [])
  const picked = typeof before?.pick === "object" ? values[before.pick.by] : null
  return useMemo(() => {
    if (!before || !got || picked === undefined || picked === "") return null
    return got.data ? { got, ...readOut(before, values, got.data) } : { ...NOTHING, got }
  }, [before, got, picked])
}
