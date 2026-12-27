// What the pages about going live call things: how a place is, how far a version is, and what a yes to it would cover.

import type { Input, Name, Output } from "../../../api/operations"
import type { Row } from "../connect/use"
import { clock, dayLabel } from "../format"
import type { State } from "../states"
import { inWords } from "../words"

export type Release = Row<"releases.list">
export type LivePlace = Row<"places.list">
export type Domain = LivePlace["domains"][number]
export type DataCopy = Row<"copies.list">
export type Backup = Row<"backups.list">
export type LiveOffer = NonNullable<Output<"releases.get">["offer"]>
export type { Input, Name, Output }

type Say = { mark: State; word: string }

// ── A place ──────────────────────────────────────────────────────────────────

export const PLACE: Record<LivePlace["state"], Say> = {
  empty: { mark: "todo", word: "Nothing is live here yet" },
  changing: { mark: "working", word: "Changing over now" },
  well: { mark: "done", word: "All is well" },
  slow: { mark: "stuck", word: "Slow, or with errors" },
  down: { mark: "wrong", word: "Not right" },
  stopped: { mark: "paused", word: "Taken off the network" },
  unknown: { mark: "away", word: "Nobody knows how it is" },
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
/** A place is called by its name, in small letters with lines between them. A person reads words. */
export const placeName = ({ id, kind }: Pick<LivePlace, "id" | "kind">): string => (id === "live" ? "For customers" : id === "trial" ? "To try things" : `${capital(id.replace(/-/g, " "))}${kind === "trial" ? ", to try" : ""}`)
export const whereRuns = ({ server }: Pick<LivePlace, "server">): string => (server === "here" ? "The computer of this factory" : server)

/** "512 MB", "2 GB". */
export const memoryOf = (mb: number): string => (mb >= 1_024 ? `${Number((mb / 1_024).toFixed(1))} GB` : `${mb} MB`)
/** The same back, from what somebody wrote. Null: that is no size. */
export function memoryIn(text: string): number | null {
  const [, number, unit = "mb"] = /^\s*(\d+(?:[.,]\d+)?)\s*(mb|gb)?\s*$/i.exec(text) ?? []
  return number === undefined ? null : Math.round(Number(number.replace(",", ".")) * (unit.toLowerCase() === "gb" ? 1_024 : 1))
}

export const DOMAIN: Record<Domain["state"], Say> = {
  waits_for_records: { mark: "waiting", word: "Waits for its entries" },
  waits_for_certificate: { mark: "in_progress", word: "Its certificate is on the way" },
  ok: { mark: "done", word: "It works" },
  failed: { mark: "wrong", word: "It does not work" },
}

/** Ordinary settings as lines to write in: "SHOP_NAME = Garden". */
export const settingsText = (settings: Record<string, string>): string => Object.entries(settings).map(([name, value]) => `${name} = ${value}`).join("\n")
export function settingsIn(text: string): { settings: Record<string, string> } | { wrong: string } {
  const settings: Record<string, string> = {}
  for (const line of text.split("\n").filter((each) => each.trim())) {
    const [, name, value = ""] = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s?(.*)$/.exec(line) ?? []
    if (!name) return { wrong: `“${line.trim().slice(0, 40)}” has no name in front. It is written like this: SHOP_NAME = Garden` }
    settings[name] = value.trim()
  }
  return { settings }
}

// ── A version ────────────────────────────────────────────────────────────────

export const RELEASE: Record<Release["state"], Say> = {
  building: { mark: "in_progress", word: "Being put together" },
  checking: { mark: "in_review", word: "Being tried" },
  ready: { mark: "waiting", word: "Waits for your yes" },
  not_ready: { mark: "wrong", word: "Not ready" },
  live: { mark: "done", word: "Live" },
  went_back: { mark: "canceled", word: "Taken back" },
  replaced: { mark: "read", word: "It was live before" },
}
const WAITS: readonly Release["state"][] = ["ready", "building", "checking", "not_ready"]
/** The newest number first, and what waits for a yes before what is still made. */
export function waitsIn(releases: readonly Release[], live: Release | null): Release[] {
  const newer = (one: Release): boolean => one.state !== "not_ready" || !live || Number(one.id) > Number(live.id)
  return releases.filter((one) => WAITS.includes(one.state) && newer(one)).sort((a, b) => WAITS.indexOf(a.state) - WAITS.indexOf(b.state) || Number(b.id) - Number(a.id))
}
export const beforeIn = (releases: readonly Release[]): Release[] => releases.filter(({ state }) => state === "replaced" || state === "went_back").sort((a, b) => (b.at ?? 0) - (a.at ?? 0) || Number(b.id) - Number(a.id))

const small = (count: number): string => inWords(count).toLowerCase()
/** How much of what was agreed was seen in exactly this version. What was not seen is named beside it, and is no part of this number. */
export function provenSays({ passed, unproven }: Pick<Release, "passed" | "unproven">): string {
  const all = passed + unproven.length
  if (!all) return "Nobody has tried this version yet."
  if (!passed) return "Nobody could see any of the promises working."
  if (passed < all) return `${inWords(passed)} of ${small(all)} promises ${passed === 1 ? "was" : "were"} seen working in exactly this version.`
  return all === 1 ? "The one promise was seen working in exactly this version." : `All ${small(all)} promises were seen working in exactly this version.`
}

export const DATA: Record<Release["data"], string> = {
  none: "The form of your data stays the same.",
  adds: "Something new is kept from now on. What is there stays as it is.",
  breaks: "What is there is changed. After it, going back is only possible to the copy from before, without what customers entered since.",
  unknown: "Nobody could find out what happens to it. So it counts as changed: going back is only possible to the copy from before, without what customers entered since.",
}
/** Going back throws away what customers entered since then. */
export const losesData = ({ data }: Pick<Release, "data">): boolean => data === "breaks" || data === "unknown"

// ── The offer ────────────────────────────────────────────────────────────────

/** docs/live.md, section 11: an offer is to say these apart. Until it does, `lines` holds all of them in one list. */
type Apart = { proven: string[]; risks: string[]; data: string; back: string; goes: string[] }
export type Card = { news: string[]; goes: string[]; proven: string[]; unproven: string[]; wrong: string[]; data: string; back: string; /** What the factory worked out and does not say what it is about. */ rest: string[] }

const isText = (value: unknown): value is string => typeof value === "string" && value !== ""
const textsIn = (value: unknown): string[] => (Array.isArray(value) ? value.filter(isText) : [])

export function cardOf(release: Release, offer: LiveOffer): Card {
  const apart = offer as LiveOffer & Partial<Apart>
  const risks = textsIn(apart.risks)
  const proven = textsIn(apart.proven)
  return {
    news: offer.changes,
    goes: textsIn(apart.goes).length ? textsIn(apart.goes) : offer.addresses,
    proven: proven.length ? proven : [provenSays(release)],
    unproven: release.unproven,
    wrong: risks,
    data: isText(apart.data) ? apart.data : DATA[release.data],
    back: isText(apart.back) ? apart.back : release.back,
    rest: risks.length ? [] : offer.lines,
  }
}

/** A web address without what every one of them has. */
export const hostOf = (address: string): string => address.replace(/^https?:\/\//, "").replace(/\/$/, "")

// ── When ─────────────────────────────────────────────────────────────────────

/** Inside a sentence, always with the time: "today, 16:05", "yesterday, 16:05", "Friday, 19 December, 16:05". */
export function moment(at: number, now: number): string {
  const day = dayLabel(at, now)
  return `${day === "Today" || day === "Yesterday" ? day.toLowerCase() : day}, ${clock(at)}`
}

// ── Copies of what customers entered ─────────────────────────────────────────

export const COPY_WHY: Record<DataCopy["why"], string> = {
  before_change: "Before a new version",
  daily: "The one of the day",
  by_hand: "Made by hand",
  before_restore: "Before an older one was put back",
  before_remove: "Before the place was closed",
}

/** One that opened stands for safety. One that nobody opened is only a hope. */
export const copyState = ({ checked, wrong }: { checked: unknown; wrong?: string | boolean }): Say => (wrong ? { mark: "wrong", word: "It is damaged" } : checked ? { mark: "done", word: "It was opened, and it is whole" } : { mark: "todo", word: "Nobody has opened it yet" })
