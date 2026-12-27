// What counts as proof. The model says what it saw; this decides whether that
// may be believed. Nothing the model or the product says changes these rules.

import type { Assertion, Evidence, EvidenceKind, Recipe, Verdict } from "../computer/contract.ts"
import { type Lack, proofs, why } from "./means.ts"
import type { TesterEnd } from "./tester.ts"
import type { World } from "./world.ts"

/** What the tester reported. With a lack it could not even try. */
export type Claim = Pick<Verdict, "result" | "observed"> & { lack?: Lack }

/** One thing the tester tried, and the code of the proof that shows what came of it. */
export type Case = { did: string; saw: string; proof: string }

/** Everything that happened while one behaviour was checked. `turn` counts the calls of the tester. */
export type History = {
  kept: { evidence: Evidence; turn: number; sound: boolean; /** Goes with the proof, such as a file that a command wrote, and cannot stand in for it. */ aside?: boolean; /** Words that the page holds and the picture does not show. */ lacks?: string[]; code: string }[]
  /** Turn of the last action, whether it worked or not. Zero when there was none. */
  lastAction: number
  /** Whether the tester tried to use the product, and whether that ever worked. Starting it again is not using it. */
  tried: boolean
  acted: boolean
  /** Each time that using it worked, except for the very same once more. `opens` is true when a page was only opened. */
  uses: { turn: number; opens: boolean }[]
  /** The turns in which the product said by a code of its own that it does not do what it was asked. A page has no such code. */
  refusals: number[]
  /** The last time the product stopped responding, which leaves nothing to take a picture of. */
  stuck: { turn: number; code: string } | null
}

/** Recorded from start to end by the engine, so there is no moment at which they are taken. */
const recordings: readonly EvidenceKind[] = ["video", "trace", "network", "log"]

/** Proof that takes eyes to judge. Where it was agreed, the behaviour depends on how something looks. */
const pictures: readonly EvidenceKind[] = ["screenshot", "video"]
export const needsEyes = (assertion: Assertion): boolean => assertion.requires.some((kind) => pictures.includes(kind))

/** The proof that shows what the tester looked at. Without it nobody can tell that it looked at all. */
const captureOf = (surface: Assertion["surface"]): EvidenceKind => proofs[surface].proves[0]!

/** What can be recorded for a behaviour on each surface. Nobody can use a desktop yet. */
export const recordable = (surface: Assertion["surface"], recipe: Recipe): EvidenceKind[] =>
  surface === "desktop" ? [] : [...proofs[surface].proves, ...proofs[surface].also].filter((kind) => kind !== "log" || recipe.services.length > 0)

/** A product that stopped responding after the last action has shown a fail, whatever else is missing. */
const showsStuck = (result: "pass" | "fail", history: History): boolean => result === "fail" && history.stuck !== null && history.stuck.turn >= history.lastAction

const capturesNow = (result: "pass" | "fail", history: History): History["kept"] => history.kept.filter((item) => item.turn >= history.lastAction && (item.sound || result === "fail"))

/** Kinds that the tester still has to capture before it may report a pass or a fail. */
export function missingCaptures(assertion: Assertion, result: "pass" | "fail", history: History): EvidenceKind[] {
  if (showsStuck(result, history)) return []
  const now = capturesNow(result, history)
  // Where a mail was agreed as the proof, the letter box is what the tester has to look at.
  const looked = assertion.requires.includes("mail") ? [] : [captureOf(assertion.surface)]
  const needed = new Set([...assertion.requires.filter((kind) => !recordings.includes(kind)), ...looked])
  return [...needed].filter((kind) => !now.some((item) => item.evidence.kind === kind && item.aside !== true))
}

/** What works once can fail for the next thing. So a pass names more than one case, whichever model tests. */
const leastCases = 2
const another = `Do what the behaviour describes once more, as unlike the first time as it allows: further down a list that has grown longer, in another state, or with a long or strange value. Capture what comes of it, then record all of it under "cases". The codes of proof from earlier in this check count too.`

/** Why the cases do not carry a pass, or null. Each has proof of its own, and the product was used in between. */
export function casesFault(surface: Assertion["surface"], cases: Case[], history: History): string | null {
  const kind = captureOf(surface)
  // A file that a command wrote shows a case as well as what it printed, and a mail as well as a page.
  const captures = history.kept.filter((item) => item.sound && (item.evidence.kind === kind || item.evidence.kind === "mail"))
  if (cases.length < leastCases) return `A pass takes at least ${leastCases} cases that differ, each with proof of its own, and you gave ${cases.length === 0 ? "none" : cases.length}. A fault often sits right next to the case that works. ${another}`
  const turns = cases.map(({ proof }) => captures.find((item) => item.code === proof.trim())?.turn)
  const without = turns.indexOf(undefined)
  if (without >= 0) return `Case ${without + 1} has no proof: its code belongs to no ${kind} of this check.`
  const claims = cases.findIndex(({ saw, proof }) => captures.find((item) => item.code === proof.trim())!.lacks?.some((text) => names(saw, text)))
  if (claims >= 0) return `Case ${claims + 1} says that you saw words which its picture does not show. The answer to that screenshot tells which, and why. Say only what a person can see in the picture. When the behaviour needs somebody to read those words, it does not hold, and that is a fail.`
  // Opening the same page again is no new case, unless looking at it is all there is to do.
  const uses = history.uses.some(({ opens }) => !opens) ? history.uses.filter(({ opens }) => !opens) : history.uses
  const moments = [...new Set(turns as number[])].sort((a, b) => a - b)
  const apart = moments.filter((turn, index) => index === 0 || uses.some((use) => use.turn > moments[index - 1]! && use.turn <= turn))
  return apart.length >= leastCases ? null : `These cases show one and the same moment, because between their proofs you did nothing with the product, or only the very same again. ${another}`
}

/** Whether somebody who says this speaks of that text. What stands in brackets behind it may be said in other words. */
function names(saw: string, text: string): boolean {
  const plain = (words: string) => words.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
  const core = plain(text.replace(/\([^)]*\)/g, "")) || plain(text)
  return core !== "" && ` ${plain(saw)} `.includes(` ${core} `)
}

/** Why nothing shows that the product refuses the starting situation, or null. Only one that gives no codes is taken at the word of the tester. */
export function refusalFault(code: string | undefined, history: History): string | null {
  if (!history.tried) return "You have not used the product yet."
  const shown = history.kept.find((item) => item.code === code?.trim())
  if (shown === undefined) return "It needs the proof code of the answer in which the product refused."
  return history.refusals.includes(shown.turn) ? null : "That proof shows no refusal, because the product reported success there. Give the code of the answer in which it refused. When it never did, you can go on and try the behaviour."
}

/** The codes that show that the tester has received proof from after its last action. */
export function currentCodes(result: "pass" | "fail", history: History): string[] {
  const stuck = showsStuck(result, history) ? [history.stuck!.code] : []
  return [...capturesNow(result, history).map((item) => item.code), ...stuck]
}

/** Why a pass is worth nothing because the world was not as agreed, or null. */
export function worldFault({ given }: Assertion, world: World | null | undefined): string | null {
  if (given?.now === undefined && !given?.before?.length) return null
  if (!world) return "nothing shows that the day and what was done before were as agreed"
  if (world.why !== null) return world.why
  const undone = world.before.find(({ why }) => why !== null)
  if (undone) return `this was not done: ${undone.sentence}`
  return (given.now ?? null) === (world.now?.asked ?? null) && JSON.stringify(given.before ?? []) === JSON.stringify(world.before.map(({ sentence }) => sentence)) ? null : "the world that was prepared is not the one that was agreed"
}

/** The final word on one behaviour, once the tester has ended and all recordings are stored. `blind` says why the tester cannot see pictures, or is null when it can. `world` is what the machine prepared for it. */
export function decide(assertion: Assertion, claim: Claim | null, history: History, end: TesterEnd, broken: string | null, blind: string | null, world: World | null = null): Verdict {
  const evidence = history.kept.map((item) => item.evidence.id)
  const verdict = (result: Verdict["result"], observed: string): Verdict => ({ assertion: assertion.id, result, observed, evidence })
  if (claim === null) return verdict("unproven", `The tester ended without a verdict. ${end.detail}`.trim())
  if (claim.result !== "fail" && blind !== null && needsEyes(assertion)) return verdict("unproven", `This was to be proven with a picture, and the tester cannot see pictures. ${blind} It said: ${claim.observed}`)
  if (claim.lack !== undefined) return { ...verdict("unproven", `Could not be tried. ${why(claim.lack)} ${claim.observed}`), cannot: why(claim.lack), lack: claim.lack }
  if (claim.result === "unproven") return verdict("unproven", claim.observed)

  const missing = [
    ...missingCaptures(assertion, claim.result, history),
    // The recordings of a page that hangs may be lost with it.
    ...assertion.requires.filter((kind) => !showsStuck(claim.result as "pass" | "fail", history) && recordings.includes(kind) && !history.kept.some((item) => item.evidence.kind === kind)),
  ]
  const doubt = !(claim.result === "fail" ? history.tried : history.acted)
    ? "it never used the product"
    : missing.length > 0
      ? `the agreed proof is missing: ${missing.join(", ")}`
      : claim.result === "fail"
        ? null
        : end.why !== "final"
          ? `it did not end normally: ${end.detail || end.why}`
          : broken !== null
            ? `the product or its browser broke down: ${broken}`
            : worldFault(assertion, world)
  return doubt === null ? verdict(claim.result, claim.observed) : verdict("unproven", `The tester reported "${claim.result}", but ${doubt}. It said: ${claim.observed}`)
}
