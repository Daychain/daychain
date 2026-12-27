// Saying yes in the app. The page asks for it and never sees more than the result: the window of the system shows the text that the factory wrote,
// macOS finds out that it is you, and only then there is a signature. It counts for that one text and nothing else.

import { call } from "../../../shell/ui/calls"
import { callsOf, wordsOf, type Ask } from "../calls"
import type { Factory } from "../factory"
import { lookKey, type AppKey } from "./key"

export type YesEnd =
  | { is: "yes" }
  /** Closed, or nobody came. Nothing was agreed to. */
  | { is: "not" }
  /** Somebody settled it meanwhile, or its time was over. */
  | { is: "over" }
  /** This app cannot: `key` says why, and the page of the factory can. */
  | { is: "cannot"; key: AppKey }
  | { is: "wrong"; why: string }

const nameOf = (factory: Factory): string => factory.seat.get().name

/** One press, the window of the system, done. */
export async function sayYes(factory: Factory, ask: Pick<Ask, "id">): Promise<YesEnd> {
  let key = await lookKey(factory)
  if (key.is === "unknown") return { is: "wrong", why: `${nameOf(factory)} does not answer. Try it again in a moment.` }
  if (key.is !== "ready") return { is: "cannot", key }
  const calls = callsOf(factory)
  const got = await calls.ask("asks.get", { ask: ask.id })
  if (got.got === "silence") return { is: "wrong", why: `${nameOf(factory)} does not answer. Try it again in a moment.` }
  if (got.got === "problem") return got.problem.code === "not-found" || got.problem.code === "gone" ? { is: "over" } : { is: "wrong", why: wordsOf(got.problem, nameOf(factory)).what }
  const now = got.data
  if (now.state !== "open") return { is: "over" }
  if (!now.text) return { is: "wrong", why: "You cannot decide this one, or the factory is older than this app." }
  const said = await call("yes_ask", { text: now.text }).catch((why: Error) => why)
  if (said instanceof Error) return { is: "wrong", why: said.message }
  if (said.done === "closed") return { is: "not" }
  if (said.done === "unknown") {
    // The key went since it was looked at.
    key = await lookKey(factory)
    return key.is === "ready" ? { is: "wrong", why: "The key of this app is a new one. Try it again." } : { is: "cannot", key }
  }
  const sent = await calls.change("asks.settle", { ask: now.id, seen: now.seen, yes: true, proof: { kind: "app", answer: said.answer } }, { says: "your yes" })
  const end = sent.got === "unsure" ? await sent.end : sent
  if (end.got === "no" || end.got === "lost") return end.why.code === "settled" ? { is: "over" } : { is: "wrong", why: wordsOf(end.why, nameOf(factory)).what }
  return { is: "yes" }
}
