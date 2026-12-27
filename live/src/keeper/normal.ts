// Whether something is wrong, as pure code over numbers. The numbers and their
// limits are proposals of docs/live.md, section 7.

import { type Alone, type BackAlone, type Counted, type FaultKind, type Id, type Millis, type Normal, WATCH } from "../../contract"
import { count } from "../words"

const DAY = 86_400_000, FIVE = 5 * 60_000

/** What is usual here. Null until there are three days, because one quiet day says nothing. */
export function normalOf(counted: Counted[], now: Millis): Normal | null {
  const from = now - 14 * DAY, mine = counted.filter(one => one.at >= from && one.asked > 0)
  if (!mine.length || now - Math.min(...mine.map(one => one.at)) < 3 * DAY) return null
  const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!
  const asked = mine.reduce((sum, one) => sum + one.asked, 0)
  return { asked: middle(mine.map(one => one.asked)), failedPart: mine.reduce((sum, one) => sum + one.failed, 0) / asked, refusedPart: mine.reduce((sum, one) => sum + one.refused, 0) / asked, p95: middle(mine.map(one => one.p95)), from, until: now }
}

/** What the last looks showed. `crashes` and `memory` are moments of the last ten minutes. */
export type Seen = { failedChecks: number; crashes: Millis[]; memory: Millis[]; disk: { store: string; part: number; days: number | null }[]; /** Of the server itself. Null: not looked at for this place. */ freeMb: number | null; /** No longer started again by Docker. */ ended: boolean }
export type Sign = { kind: FaultKind; facts: string[] }

const sum = (some: Counted[], of: "asked" | "failed" | "refused") => some.reduce((all, one) => all + one[of], 0)
const part = (some: Counted[], of: "failed" | "refused") => (sum(some, "asked") ? sum(some, of) / sum(some, "asked") : null)
const recentOf = (counted: Counted[], now: Millis) => counted.filter(one => one.at > now - FIVE)

const percent = (part: number) => `${(part * 100).toFixed(part < 0.1 ? 1 : 0)} percent`

/** `counted` is of the version that is live, `before` of the one that it replaced, from the last half hour in which that was live. */
export function signsOf(counted: Counted[], seen: Seen, normal: Normal | null, now: Millis, before: Counted[] = []): Sign[] {
  const signs: Sign[] = [], { errors, refused, slow, disk, crashes, downAfterChecks } = WATCH
  if (seen.ended) signs.push({ kind: "down", facts: ["It stopped, and starting it again did not help."] })
  else if (seen.failedChecks >= downAfterChecks) signs.push({ kind: "down", facts: [`${count(seen.failedChecks, "check")} in a row did not get an answer.`] })
  const recent = recentOf(counted, now), asked = sum(recent, "asked"), failed = sum(recent, "failed"), turned = sum(recent, "refused")
  if (failed >= errors.least && failed / asked > Math.max(errors.part, (normal?.failedPart ?? 0) * errors.timesNormal)) signs.push({ kind: "errors", facts: [`${failed.toLocaleString("en")} of ${count(asked, "request")} failed within five minutes.`, ...(normal ? [`Usual here is ${percent(normal.failedPart)}.`] : [])] })
  // Some are always refused, for example a wrong password. So only a jump says something, against what is usual or against the version before.
  const usual = Math.max(normal?.refusedPart ?? 0, part(before, "refused") ?? 0)
  if (turned >= refused.least && turned / asked > Math.max(refused.part, usual * refused.timesNormal)) signs.push({ kind: "refused", facts: [`${turned.toLocaleString("en")} of ${count(asked, "request")} were refused by the product within five minutes.`, `Usual here is ${percent(usual)}.`] })
  const long = counted.filter(one => one.at > now - slow.minutes * 60_000 && one.asked > 0), many = long.reduce((sum, one) => sum + one.asked, 0), least = Math.min(...long.map(one => one.p95))
  if (many >= slow.least && long.length >= 2 && least > slow.p95Ms && least > (normal?.p95 ?? 0) * slow.timesNormal) signs.push({ kind: "slow", facts: [`The slowest twentieth took more than ${(least / 1000).toFixed(1)} seconds for ten minutes.`] })
  if (seen.memory.length) signs.push({ kind: "memory", facts: [`It ran out of memory ${count(seen.memory.length, "time")} within ten minutes and was started again.`] })
  if (seen.crashes.length >= crashes.count) signs.push({ kind: "crash", facts: [`It stopped by itself ${count(seen.crashes.length, "time")} within ten minutes.`] })
  // One thing for a person to do, however many rooms are running full.
  const full = seen.disk.filter(({ part, days }) => part >= disk.warnPart || (days !== null && days <= disk.fullInDays)).flatMap(({ store, part, days }) => [`The room for "${store}" is ${percent(part)} full.`, ...(days !== null && days <= disk.fullInDays ? [`At this pace it is full in ${count(Math.max(1, Math.round(days)), "day")}.`] : [])])
  if (seen.freeMb !== null && seen.freeMb < disk.leastMb) full.push(`The disk of this server has only ${count(seen.freeMb, "MB", "MB")} left.${seen.freeMb < disk.callMb ? " Nothing new goes live until there is more." : ""}`)
  if (full.length) signs.push({ kind: "disk", facts: full })
  return signs
}

/** Whether a person has to be told at once, also at night. */
export const callsPerson = (sign: Sign, seen: Seen): boolean => sign.kind === "down" || (sign.kind === "memory" && seen.memory.length >= WATCH.crashes.count) || (sign.kind === "crash") || (sign.kind === "disk" && (seen.disk.some(one => one.part >= WATCH.disk.stopPart) || (seen.freeMb !== null && seen.freeMb < WATCH.disk.callMb)))

/** Bad enough that the version before is better. */
export const grave = (sign: Sign, seen: Seen): boolean => sign.kind === "errors" || (callsPerson(sign, seen) && sign.kind !== "disk")

/**
 * Whether at least one of the grave signs is new with this version. Where it was as bad before, going back helps nobody. `openThen`: what
 * was wrong with the version before when it was replaced.
 */
export function worse(kinds: FaultKind[], mine: Counted[], before: Counted[], openThen: FaultKind[], now: Millis): boolean {
  const then = part(before, "failed")
  return kinds.some(kind => (kind === "errors" ? then === null || (part(recentOf(mine, now), "failed") ?? 0) >= then * WATCH.errors.timesBefore : !openThen.includes(kind)))
}

/** Going back is also a change for customers, so all of it has to be true. */
export function mayGoBack(o: {
  alone: Alone["back"]
  /** When this version went live, whatever became of its settings later. */
  since: Millis
  now: Millis
  before: { release: Id; data: "kept" | "lost_since_copy" | "not_possible" } | null
  /** At least one of the grave signs is new with this version, see `worse`. */
  worse: boolean
  /** It ran well enough until somebody changed its settings. So the version before is not the answer. */
  settingsChanged: boolean
  wentBackBefore: boolean
}): BackAlone {
  if (!o.alone) return { ok: false, why: "not_allowed" }
  if (o.wentBackBefore) return { ok: false, why: "already_went_back" }
  if (o.now - o.since > Math.min(o.alone.minutes, WATCH.close.mostMinutes) * 60_000) return { ok: false, why: "too_late" }
  if (o.settingsChanged) return { ok: false, why: "settings_changed" }
  if (!o.before) return { ok: false, why: "nothing_before" }
  if (o.before.data !== "kept") return { ok: false, why: "loses_data" }
  if (!o.worse) return { ok: false, why: "was_like_that_before" }
  return { ok: true, to: o.before.release }
}

/** Why it stays as it is, for the person who is called. */
export const STAYS: Record<Extract<BackAlone, { ok: false }>["why"], string> = {
  not_allowed: "It does not go back by itself, because nobody allowed that here.",
  too_late: "It does not go back by itself, because it has been live for longer than was allowed for that.",
  loses_data: "It does not go back by itself, because what customers entered since the change would be set aside.",
  nothing_before: "It cannot go back, because there is no version before it.",
  was_like_that_before: "It does not go back by itself, because the version before was about as bad.",
  already_went_back: "It does not go back once more, because it already went back here.",
  settings_changed: "It does not go back by itself, because its settings were changed since it went live. Perhaps they are the reason.",
}
