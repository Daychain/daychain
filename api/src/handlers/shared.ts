// What several handlers need: passing a reading or an action on to the project, and the sentence a person reads before they say yes.

import type { Along, Answer, Caller, ProjectPort } from "../../contract"
import { problem } from "../../ends"
import type { Input, Name, Output } from "../../operations"
import { digest } from "../fit"
import type { At, Kit, Own } from "../kit"
import { asOf, byHandIn, part } from "../ports/shape"
import { isRefusal, Refused, refuse, Unsure } from "../refuse"
import { onlySome } from "../rights"
import { quote, whole } from "../words"

export type Trial = Awaited<ReturnType<NonNullable<Own<Name>["would"]>>>
export const will = (would: string | string[], costs: string | null = null): Trial => ({ would: [would].flat(), possible: true, costs, files: [] })
export const as = (caller: Caller): string => (caller.kind === "program" ? asOf(caller.person.id, caller.program.id) : asOf(caller.kind === "person" ? caller.person.id : "nobody", null))
export const paged = <T>(items: readonly T[], input: { after?: string; limit?: number }, idOf: (item: T) => string | number) => part(items, input, idOf) ?? refuse("gone", "What that place pointed at is not in this list any more. Begin again without `after`.", { at: "after" })
/** The person behind a call. */
export const whoOf = (caller: Caller): Extract<Caller, { person: unknown }> => (caller.kind === "nobody" ? refuse("signed-out", "This needs a sign-in.") : caller)

/**
 * What stands for a project that this caller was not given: its id, and its name as people wrote it. For what is about the whole factory and has no
 * project of its own, as a line of trouble. A caller who sees every project gets nothing taken away.
 */
export async function foreign(kit: Kit, at: At): Promise<(value: unknown) => boolean> {
  if (onlySome(at.caller) === null) return () => false
  const known = (await kit.own("projects.list", { limit: 200, archived: true }, at).catch(() => null))?.items ?? kit.o.projects().map(({ id }) => ({ id, name: id }))
  const others = known.filter(({ id }) => !kit.sees(at.caller, id)).flatMap(({ id, name }) => [id, name].map(word => word.toLowerCase())).filter(Boolean)
  return value => { const text = JSON.stringify(value).toLowerCase(); return others.some(word => text.includes(word)) }
}

/** One call from inside another one, as its data. What it refuses is refused here in the same words. */
export async function asked<N extends Name>(kit: Kit, name: N, input: Input<N>, at: At): Promise<Output<N>> {
  const answer: Answer = await kit.call(name, input, at)
  if (answer.got === "data") return answer.data as Output<N>
  const why = answer.got === "problem" ? answer.problem : problem("broken", `${name} gave no data.`)
  throw new Refused(why.code, why.detail, { at: why.at, retry: why.retry ?? undefined })
}
/** One reading that the project answers by itself. */
export const read = <N extends Name>(kit: Kit, name: N): Own<N> => ({ run: (input, at) => kit.port(at).read(name, input, at.signal) })
/** The person who said yes to it, and a name for this very call. With that name an engine does it once, also when the service ended in the middle and the call comes again. */
const alongOf = (at: At, name: Name): Along => {
  const yes = at.yes?.id ?? at.again ?? null
  return { ...(yes === null || asOf(yes, null) === as(at.caller) ? {} : { yes: asOf(yes, null) }), ...(at.once === null ? {} : { once: digest([at.once, name]) }) }
}
/** Passes an action on. What the engine refuses comes back in its own words. */
export async function act(port: ProjectPort, name: Name, input: Record<string, unknown>, at: At): Promise<{ says: string; id: string | null; ids?: string[] }> {
  const answer = await port.act(name, input, as(at.caller), alongOf(at, name))
  if (!answer.ok) refuse(answer.settled ? "settled" : "refused", answer.says)
  return answer
}
/** What the engine would say to it after a person's yes. Where it would not do it, that is said now and not after somebody has read all of it. */
export async function could(port: ProjectPort, name: Name, input: Record<string, unknown>, at: At): Promise<string> {
  const answer = await port.act(name, input, as(at.caller), { try: true, yes: asOf(whoOf(at.caller).person.id, null) })
  if (!answer.ok) refuse(answer.settled ? "settled" : "refused", answer.says)
  return answer.says
}
/**
 * Whether a person has to decide it. The engine says so, by the rules by which it takes or refuses the action afterwards, and there is no second list
 * of them here. `input`: what goes to the engine, where that is not the input of the operation.
 */
export async function personFor(port: ProjectPort, name: Name, input: Record<string, unknown>, at: At): Promise<string | null> {
  return port.person ? port.person(name, input, as(at.caller)) : "Nobody can say who may do this in this project."
}
export const byEngine = <N extends Name>(kit: Kit, name: N): NonNullable<Own<N>["decides"]> => (input, at) => personFor(kit.port(at), name, input as Record<string, unknown>, at)
/** After a break in the middle: the engine knows the call by its name, so it is simply made again and gives what the first time gave. */
export const again = (kit: Kit) => async (_: unknown, at: At): Promise<null> => {
  if (await kit.port(at).once?.()) return null
  throw new Unsure("engine-silent", "The factory stopped in the middle of this call before, and its engine cannot say whether it was done. Look at how things stand, and use a new key if it was not.")
}
/** `byHand`: only what somebody changes by hand has to be as the caller saw it. That a task was merged meanwhile takes nothing from their change. */
export function sameAs(at: At, now: { version: string }, o: { byHand?: true } = {}): void {
  const seen = at.options.if, part = (version: string): string => (o.byHand ? byHandIn(version) : version)
  if (seen !== undefined && part(seen) !== part(now.version)) refuse("changed", "It is not as you saw it any more. Somebody changed it, or the work went on.", { at: "if", now })
}
/** "Garden shop", in quotation marks. */
export async function named(port: ProjectPort, signal: AbortSignal): Promise<string> { return port.read("projects.get", { project: port.id }, signal).then(it => quote(it.name, 80), () => quote(port.id, 80)) }
export const goalOf = (port: ProjectPort, goal: string, signal: AbortSignal): Promise<Output<"goals.get">> => port.read("goals.get", { project: port.id, goal }, signal)
export const taskOf = (port: ProjectPort, task: string, signal: AbortSignal): Promise<Output<"tasks.get">> => port.read("tasks.get", { project: port.id, task }, signal)
export const noteOf = (input: { note?: string }): string => (input.note ? ` The reason that goes with it: ${whole(input.note)}.` : "")
export type { Input }
/** An engine that has no usual budget refuses a goal without one, and its sentence does not say what to do about it. */
export const unpriced = (given: number | undefined) => (error: unknown): never => {
  if (given === undefined && isRefusal(error) && /needs a budget/.test(error.message)) refuse("wrong", "This project has no usual budget for a goal, so the call has to name one.", { at: "budgetUsd" })
  throw error
}
