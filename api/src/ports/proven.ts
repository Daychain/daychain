// What is proven of a goal and what is not, for somebody who does not program. Not proven is not wrong: a point that nobody could try here has a state of
// its own, with the reason and what helps. The engine takes over what an earlier run showed, so each point says when it was really seen, and in which run.
// All of it is read from the record as it is, so a goal that ended long ago gets the same words.

import type { Assertion, ValidationRun } from "../../../engine/src/contract"
import { met, type Met } from "../../../engine/src/validate/met"
import { type Lack, why as needs } from "../../../engine/src/validate/means"
import type { Id, Millis } from "../../contract"
import { cut, few, line, listed, upper } from "../words"

export type Stands = "proven" | "wrong" | "not-tried" | "not-seen"
type Verdict = ValidationRun["verdicts"][number]
export type Shown = { stands: Stands; by: "product" | "tests" | "person" | null; why: string | null; next: string | null; at: Millis | null; run: Id; fresh: boolean }
export type Counts = { all: number; proven: number; wrong: number; notTried: number; notSeen: number }

// Before the engine kept a reason apart, the tester said it in its own words.
const COULD_NOT = /\b(?:no (?:control|way|tool|option|means|access|browser|window|device|setting)\b|(?:could|can)(?: ?not|n't) (?:be )?(?:tr(?:y|ied)|test(?:ed)?|check(?:ed)?|reach(?:ed)?|set|change|open(?:ed)?|resiz\w*|reproduc\w*|verif\w*|exercis\w*|establish\w*|simulat\w*|arrang\w*)\b|unable to\b|not (?:available|possible) (?:here|in this|on this|with)|\b(?:exposes?|offers?|provides?|has|have) no\b|only (?:a|one) (?:window|tab|viewport)\b)/i
const REASONS: [RegExp, Lack][] = [
  [/\b(?:viewport|screen (?:size|width)|window size|portrait|landscape|css pixels?|phone[- ]siz\w*|resiz\w*|second (?:tab|window))\b/i, "window"], [/\b(?:clock|next day|midnight|another (?:day|date|time)|wait(?:ing)? (?:for )?(?:an hour|a day|\d+ minutes))\b/i, "clock"],
  [/\b(?:e-?mail|internet|another machine|third[- ]party|external service|network access)\b/i, "outside"], [/\b(?:very same moment|simultaneous\w*|at the same time|concurren\w*)\b/i, "together"], [/\b(?:administrator|root|another user|operating system)\b/i, "system"],
]
const LOOK = "Look at it yourself, and say whether it is right."
/** What helps, by what is missing. */
const HELPS: Partial<Record<Lack, string>> = { window: "Open the product on a phone, or in a narrow window, and look yourself.", outside: "Try it yourself where the product can reach the outside, and say whether it is right.", clock: "Look again on another day, or say yourself that it is right." }

/** Why nobody could try a point, in one sentence. Null: it was tried, and only nothing shows it yet. */
function whyNot({ result, cannot, lack, observed }: Verdict): { why: string; lack: Lack | null } | null {
  if (result !== "unproven") return null
  if (cannot) return { why: lack && line(cannot).toLowerCase() === needs(lack as Lack).toLowerCase() ? needs(lack as Lack) : line(cannot), lack: (lack as Lack | undefined) ?? null }
  if (!COULD_NOT.test(observed)) return null
  const found = REASONS.find(([words]) => words.test(observed))?.[1] ?? null
  return found === "window" ? { why: "It needs a screen of another size than the one it was tried on.", lack: found } : found ? { why: needs(found), lack: found } : { why: "What it needs is not there where the product is tried.", lack: null }
}
/** Notes that the engine writes for itself in place of what was seen. */
const seenIn = (evidence: readonly string[]): Id | null => /^(run-\d{14}-[\w]+)\./.exec(evidence[0] ?? "")?.[1] ?? null

/** Every point of the last of these runs, and how it stands. `runs`: all of a goal, the oldest first. */
export function shownIn(runs: readonly ValidationRun[], at: number): Map<Id, Shown> {
  const run = runs[at]!, same = (a: Verdict, b: Verdict | undefined): boolean => b !== undefined && a.result === b.result && a.observed === b.observed
  return new Map(run.verdicts.map(verdict => {
    // The files say it. A point without a file was taken over when an earlier run says the same in the same words.
    let from = at
    while (from > 0 && same(verdict, runs[from - 1]!.verdicts.find(({ assertion }) => assertion === verdict.assertion))) from--
    const named = seenIn(verdict.evidence), first = named !== null && runs.some(({ id }) => id === named) ? runs.find(({ id }) => id === named)! : runs[from]!, files = run.evidence.filter(({ id }) => verdict.evidence.includes(id)).map(file => file.at)
    const not = whyNot(verdict), stands: Stands = verdict.result === "pass" ? "proven" : verdict.result === "fail" ? "wrong" : not ? "not-tried" : "not-seen", by = (verdict as { by?: string }).by
    return [verdict.assertion, {
      stands, by: stands !== "proven" ? null : by === "tests" ? "tests" : by === "person" ? "person" : "product", why: not?.why ?? null,
      next: not ? (not.lack ? HELPS[not.lack] ?? LOOK : LOOK) : stands === "not-seen" ? "Have it tried again, or look at it yourself." : null, at: files.length ? Math.max(...files) : first.endedAt ?? null, run: first.id, fresh: first.id === run.id,
    }] as const
  }))
}
export function countsOf(shown: ReadonlyMap<Id, Shown>): Counts {
  const all = [...shown.values()], many = (stands: Stands): number => all.filter(one => one.stands === stands).length
  return { all: all.length, proven: many("proven"), wrong: many("wrong"), notTried: many("not-tried"), notSeen: many("not-seen") }
}
/** "14 of 15 points are proven, and one could not be tried." */
export function countsSay({ all, proven, wrong, notTried, notSeen }: Counts): string {
  if (all === 0) return "Nothing was tried yet."
  if (proven === all) return all === 1 ? "Its one point is proven." : `All ${all} points are proven.`
  const rest = [wrong ? `${few(wrong)} ${wrong === 1 ? "is" : "are"} not right` : "", notTried ? `${few(notTried)} could not be tried` : "", notSeen ? `${few(notSeen)} ${notSeen === 1 ? "is" : "are"} not shown yet` : ""].filter(Boolean)
  return proven === 0 ? `Of ${all} ${all === 1 ? "point" : "points"}, ${listed(rest)}.` : `${proven} of ${all} points ${proven === 1 ? "is" : "are"} proven${rest.length > 1 ? "," : " and"} ${listed(rest)}.`
}
/** What could not be tried, once for each reason however many points share it. */
export function untriedOf(shown: ReadonlyMap<Id, Shown>): { why: string; next: string; points: Id[] }[] {
  const by = new Map<string, { why: string; next: string; points: Id[] }>()
  for (const [id, { stands, why, next }] of shown) if (stands === "not-tried") { const known = by.get(why!); if (known) known.points.push(id); else by.set(why!, { why: why!, next: next ?? LOOK, points: [id] }) }
  return [...by.values()].sort((a, b) => b.points.length - a.points.length)
}
/** What came of a run, in a sentence, with what of it is new. A second run mostly tries only what is left. */
export function runSays(shown: ReadonlyMap<Id, Shown>): string {
  const fresh = [...shown.values()].filter(one => one.fresh).length, all = countsSay(countsOf(shown))
  return fresh === shown.size || fresh === 0 ? all : `${upper(fresh === 1 ? "one point was" : `${few(fresh)} points were`)} tried again, and the others were taken over from before. ${all}`
}
/** What a tester met on the way, once for each thing. */
export const alsoIn = (run: ValidationRun, points: readonly Assertion[] = []): Met[] => met(run.discovered, points as never)

/** The last sentence about a goal: how it ended, in counts and not in codes. */
export function goalSays(state: string, counts: Counts | null): string | null {
  if (counts === null || counts.all === 0) return null
  return state === "done" ? `Finished. ${countsSay(counts)}` : state === "done_with_exceptions" ? `Finished. ${countsSay(counts)}` : null
}
export const metShape = ({ what, detail, where, points, severity }: Met): { what: string; detail: string; where: string; points: Id[]; severity: "major" | "minor" } => ({ what: cut(what, 2_000), detail, where: cut(where, 500), points, severity })
