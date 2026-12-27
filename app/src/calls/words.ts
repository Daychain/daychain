// What went wrong, in the words of the design: plain, short, and without anything a person cannot use. The text of the
// service and its numbers are for "Copy the details".

import { clock } from "../format"
import type { Fate } from "./change"
import type { Problem } from "./line"

export type Said = {
  /** What is so, as a sentence. */
  what: string
  /** What happens now, or what the person can do. "" when there is nothing to say. */
  now: string
}

const AGAIN = "We try again by ourselves."
/** Reading is tried again. What somebody sent is not: they decide it again. */
const next = ({ change }: Problem): string => (change ? "Nothing was done. Try it again in a moment." : AGAIN)
const WORDS: Record<string, (factory: string, why: Problem) => Said> = {
  away: (factory, { change }) => ({ what: `${factory} does not answer.`, now: change ? offWhileAway(factory) : AGAIN }),
  "engine-silent": (_, why) => ({ what: "The part of the factory that does the work does not answer.", now: why.change ? next(why) : `What it wrote down can still be read. ${AGAIN}` }),
  "outside-silent": () => ({ what: "Another service did not answer.", now: "Try it again later." }),
  "slow-down": (_, why) => ({ what: "That was too much at once.", now: next(why) }),
  broken: (_, why) => ({ what: "Something in Daychain broke.", now: next(why) }),
  protocol: (factory) => ({ what: `${factory} is older than this app and does not know this yet.`, now: "Update the factory." }),
  "not-built": () => ({ what: "The factory cannot do this yet.", now: "" }),
  "not-found": () => ({ what: "This is not there any more.", now: "" }),
  gone: () => ({ what: "This is not kept any more.", now: "" }),
  role: () => ({ what: "Your role does not allow this.", now: "Ask an owner of the factory." }),
  "not-allowed": () => ({ what: "This is not allowed from here.", now: "" }),
  "person-only": () => ({ what: "Only a person can do this.", now: "" }),
  "only-here": () => ({ what: "This can only be done on the computer of the factory.", now: "" }),
  "signed-out": (factory) => ({ what: `You are not signed in at ${factory} any more.`, now: "Sign in again." }),
  changed: () => ({ what: "This changed while you read it.", now: "Nothing was sent. Look at it again." }),
  settled: () => ({ what: "Somebody settled this already.", now: "" }),
  "on-hold": () => ({ what: "Work is on hold.", now: "" }),
  left: () => ({ what: "You signed out before this was done.", now: "" }),
  "not-done": () => ({ what: "This did not get through.", now: "Nothing was done. You can send it again." }),
  lost: () => ({ what: "Nobody can say whether this was done.", now: "Look at how things stand before you do it again." }),
  "ask-no": () => ({ what: "The answer was no.", now: "Nothing was done." }),
  "ask-ended": () => ({ what: "Nobody said yes in time.", now: "Nothing was done." }),
  "ask-stale": () => ({ what: "Things changed before somebody said yes.", now: "Nothing was done." }),
  "ask-withdrawn": () => ({ what: "The request was taken back.", now: "Nothing was done." }),
}

/** Why something could not be read or was not done. `factory` is its name as the person knows it. */
export function wordsOf(why: Problem, factory: string): Said {
  const said = Object.hasOwn(WORDS, why.code) ? WORDS[why.code]!(factory, why) : null
  // "wrong", "refused", "not-now" and what a newer factory says: only its own sentence tells what the matter is.
  return said ?? { what: why.detail || why.title || "This did not work.", now: "" }
}

/** Why a button is off while the factory is away. */
export const offWhileAway = (factory: string): string => `Nothing was sent. It can be done when ${factory} answers again.`
/** Under what is still shown from before. */
export const lastHeard = (at: number): string => (at ? `You see what we last heard, at ${clock(at)}.` : "")

/** What became of something that was sent, for the one line about it. `says` is what it is to the person: "your answer". */
export function fateOf({ says, is }: Pick<Fate, "says" | "is">): Said {
  const it = says.charAt(0).toUpperCase() + says.slice(1)
  if (is === "looking") return { what: `We do not know yet if ${says} arrived.`, now: "The line broke just then. We ask the factory as soon as it is back, and do not send it twice." }
  if (is === "arrived") return { what: `${it} arrived.`, now: "" }
  if (is === "not") return { what: `${it} did not get through.`, now: "Nothing was done. You can send it again." }
  return { what: `Nobody can say whether ${says} arrived.`, now: "Look at how things stand before you do it again." }
}

/** Everything somebody needs who has to find out what happened. */
export const detailsOf = (why: Problem, at = Date.now()): string =>
  [`${why.title}${why.title ? ". " : ""}${why.detail}`, why.next, `Code: ${why.code}`, why.request && `Number: ${why.request}`, `Time: ${new Date(at).toISOString()}`].filter(Boolean).join("\n")
