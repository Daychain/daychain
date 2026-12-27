// What only a person decides, on the ways in that have no place for a proof: protocol 1 and the client contract. Whoever has the sign-in of an owner is
// not yet the owner: a program on the same computer can read that sign-in from a file. So these calls are held against the same rules as the calls of
// /api/v1, and api/ decides: api/src/rights.ts. When it needs a proof, nothing is done. A request stands there instead, and the person is told where to
// say yes to it: in the app with one press, on the page of the factory with a passkey, or in a terminal with the word. After the yes it is done, exactly
// as it was shown, so whoever asked never sends it again.

import type { Answer, Caller, Input, Name, Output } from "../../../api/contract"
import type { SignedIn } from "../auth"
import type { HttpOptions } from "../http/types"
import { no } from "../no"
import { isHuman } from "../people/roles"
import type { Attention, Id } from "../protocol"

/** Comes back when this may be done now, and otherwise refuses with a sentence. */
export type Yes = <N extends Name>(who: SignedIn, name: N, input: Input<N>, signal?: AbortSignal) => Promise<void>

export const callerOf = (who: SignedIn): Caller => ({ kind: "person", person: { id: who.person, name: who.user, role: who.role }, signIn: who.id, surface: who.surface === "desktop" ? "app" : who.surface })
/** A person's own request, as a sentence. The first way is a command, the second a page. */
export const askedOf = ({ ways, code }: { ways: string[]; code: string }): string => `This waits for your yes with a proof that it is you: ${ways.join(", or open ") || `request ${code}`}`
/** Nothing was done, and this waits for the person. The sentence is for a client that knows no better, the request itself for one that opens the window. */
export const waitsFor = (ask: { id: string; code: string; ways: string[] }): never => no("not-now", askedOf(ask), { ask: { id: ask.id, code: ask.code } })
type Problem = Extract<Answer, { got: "problem" }>["problem"]
export const refuseWith = ({ code, detail, at, now, retry }: Problem): never => no(code, detail, { at: at ?? undefined, now, retry: retry ?? undefined })

const apiOf = (o: HttpOptions) => o.api ?? no("not-now", "Nothing was done: this factory cannot check at the moment that it is you. Try again in a moment.")

export function yesOf(o: HttpOptions): Yes {
  return async (who, name, input, signal) => {
    if (o.yes) return o.yes(who, name, input, signal)
    const api = apiOf(o), given = signal ? { signal } : {}, tried = await api.call(callerOf(who), name, input, { ...given, try: true })
    if (tried.got === "problem") return refuseWith(tried.problem)
    if (tried.got !== "try") return no("broken", "Nothing was done: this factory could not say whether it needs your yes.")
    if (!tried.trial.possible) return tried.trial.problem ? refuseWith(tried.trial.problem) : no("not-now", "This cannot be done now.")
    if (!tried.trial.asks) return
    // The same thing asked twice is one request, so a new key each time makes no second one.
    const asked = await api.call(callerOf(who), name, input, { ...given, key: crypto.randomUUID() })
    if (asked.got === "problem") return refuseWith(asked.problem)
    // The proof came between the two questions, and with it this was done. Doing it twice would be wrong.
    if (asked.got !== "ask") return no("settled", "It is done. Load this again to see it.")
    return waitsFor(asked.ask)
  }
}

/**
 * An answer to something in the Inbox. What an item of the service is called in api/ depends on who answers there: the engine knows its question by its
 * own id, and the service knows it by that of the item.
 */
export async function yesToAnswer(o: HttpOptions, yes: Yes, who: SignedIn, item: Attention, said: { option: { label: string } | null; text: string }, signal?: AbortSignal): Promise<void> {
  if (!isHuman(item.class) || item.resolved !== null) return
  if (o.yes) return o.yes(who, "questions.answer", { project: item.workstream, question: item.id, seen: "" }, signal)
  const found = await questionOf(o, who, item, signal)
  if (!found) {
    // A limit that is reached, or an engine that stopped. No engine asked this, so an answer only closes the item.
    if (item.kind !== "question") return
    return no("changed", "This question is not open any more. Look again.")
  }
  const option = said.option && (found.options.find(({ label }) => label === said.option!.label) ?? no("changed", "The question has other options now. Read it again."))
  return yes(who, "questions.answer", { project: item.workstream, question: found.id, seen: found.seen, ...(option ? { option: option.id } : {}), ...(said.text ? { text: said.text } : {}) }, signal)
}
async function questionOf(o: HttpOptions, who: SignedIn, item: Attention, signal?: AbortSignal): Promise<Output<"questions.get"> | null> {
  // policy.ts: "<project>:q:<question>:<mark>:<when>".
  const [kind, question] = item.id.slice(item.workstream.length + 1).split(":"), names: Id[] = [...(kind === "q" && question ? [question] : []), item.id]
  for (const name of names) {
    const found = await apiOf(o).call(callerOf(who), "questions.get", { project: item.workstream, question: name }, signal ? { signal } : {})
    if (found.got === "data") return found.data as Output<"questions.get">
    if (found.got === "problem" && found.problem.code !== "not-found") return refuseWith(found.problem)
  }
  return null
}
