// What the list of improvements calls things: its groups, how one of them is, and where a report came from.

import type { Item, Output } from "../calls"
import { dayLabel } from "../format"
import type { State } from "../states"
import { inWords } from "../words"

export type Improvement = Item<"improvements.list">
export type Whole = Output<"improvements.get">
export type Report = Whole["reports"][number]
export type Standing = Improvement["state"]
export type Settings = Output<"improvements.settings">

/** The groups of the list, from what is worked on to what is over. A part of another one stands with that one. */
export const GROUPS: readonly { id: Exclude<Standing, "joined">; title: string; says?: string; more?: string }[] = [
  { id: "working", title: "Being repaired" },
  { id: "ready", title: "Next", says: "The most important first.", more: "The menu of a line puts it at the top." },
  { id: "new", title: "New", says: "From programs and from outside. Nobody looked at it yet." },
  { id: "watching", title: "Watched", says: "Repaired. We look 14 days whether it comes back." },
  { id: "better", title: "Better" },
  { id: "declined", title: "Put aside", says: "Only a person brings it back." },
  { id: "quiet", title: "Not seen again", says: "Nobody reported it for 90 days." },
]

export const MARK: Record<Standing, State> = { new: "todo", ready: "blocked", working: "in_progress", watching: "watching", better: "done", declined: "canceled", quiet: "idle", joined: "read" }

const DAY = 86_400_000
/** "5 days to go", while it is watched. */
export const daysLeft = (until: number, now: number): string => {
  // The clock of a page is up to a minute behind. Fourteen days that began just now are not fifteen.
  const days = Math.max(1, Math.ceil((until - now) / DAY - 0.01))
  return `${days} ${days === 1 ? "day" : "days"} to go`
}

/** How it is, in words beside its mark. `way`: how improvements begin here. */
export function stands({ state, proof, kind }: Pick<Improvement, "state" | "proof" | "kind">, now: number, way?: Settings["way"]): string {
  if (state === "new") return "New. Nobody looked at it yet"
  if (state === "ready") return way === "itself" ? "Next. It is in the order of what comes next" : "Next. It starts when somebody says so"
  if (state === "working") return kind === "wish" ? "Being made" : "Being repaired"
  if (state === "watching") return [proof?.how === "goal" ? "Proven" : "Somebody says that it is repaired", ". The factory looks whether it comes back", proof?.onMain === false && proof.how === "goal" ? "" : proof ? `, ${daysLeft(proof.until, now)}` : ""].join("")
  if (state === "better") return "Better, and it stayed that way"
  if (state === "declined") return "Put aside"
  return state === "quiet" ? "Not seen again" : "Part of another one"
}

export const KINDS = [
  { id: "fault", name: "Not right", says: "Something is broken." },
  { id: "wish", name: "A wish", says: "Somebody would like something." },
  { id: "upkeep", name: "Upkeep", says: "Something has to be kept in order." },
] as const satisfies readonly { id: Improvement["kind"]; name: string; says: string }[]

/** How bad it is, by its number. */
export const BAD = ["Only a detail", "A small thing", "Bad", "It could hardly be worse"] as const
/** The factory counts one that nobody judged like a small thing, and says only in the reason that nobody did. */
export const isJudged = ({ why }: Pick<Improvement, "why">): boolean => !why.includes("Nobody has said yet how bad it is")

/** Where a report came from. What a program or somebody outside wrote says so, on every screen. */
export function cameFrom({ source, by }: Pick<Report, "source" | "by">): string {
  if (by.through) return `Written by ${by.through}, for ${by.name}`
  if (by.kind === "program") return "Written by an outside agent"
  if (source === "github") return "From outside, on GitHub"
  if (source === "inlet") return "From outside, sent by another service"
  if (source === "tester") return "Found while it was tried"
  if (source === "live") return "Seen in what your customers have"
  if (source === "check") return "A check that failed"
  if (source === "engine") return "Seen while the team worked"
  return by.kind === "outside" ? "From outside" : "Said here"
}

/** Under a line of what happened: who did it, as far as it is not in the line itself. */
export function doneBy({ kind, through }: Report["by"]): string {
  if (through) return "An outside agent"
  return { person: "A person here", factory: "The factory", program: "An outside agent", outside: "From outside" }[kind]
}

/** A day inside a sentence: "today", "yesterday", "on Friday", "on 19 December". */
export function onDay(at: number, now: number): string {
  const day = dayLabel(at, now)
  return day === "Today" || day === "Yesterday" ? day.toLowerCase() : `on ${day}`
}

/** "4 times". Once says nothing. */
export const timesOf = (times: number): string => (times > 1 ? `${times} times` : "")

const MONTH = 30 * DAY
/** What the whole list comes to, in one or two sentences. Only what is known: what was not read is not said. */
export function sumOf(all: readonly Improvement[], waits: boolean | null, now: number): string {
  const how = (state: Standing): number => all.filter((one) => one.state === state).length
  const better = all.filter(({ state, proof }) => state === "better" && proof && proof.until > now - MONTH && proof.until <= now).length
  const working = how("working")
  const wished = all.every(({ state, kind }) => state !== "working" || kind === "wish")
  const fresh = how("new")
  return [
    better ? `${inWords(better)} got better in the last 30 days.` : "",
    working ? `${inWords(working)} ${working === 1 ? "is" : "are"} being ${wished ? "made" : "repaired"}.` : "",
    // What nobody looked at yet is said by the list itself, with its own number.
    waits === null ? "" : waits ? "One waits for your yes." : fresh ? "" : "Nothing here waits for you.",
  ]
    .filter(Boolean)
    .join(" ")
}
