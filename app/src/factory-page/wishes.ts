// What the factory made for itself: where each of them is, in words and with a mark.

import type { State } from "../states"
import type { Row } from "../connect/use"
import { sentences } from "./way"

export type Wish = Row<"wishes.list">
export type Usage = Row<"wishes.usage">

const KIND: Record<NonNullable<Wish["made"]>["kind"], string> = { skill: "Advice", check: "A check", automation: "Work that starts by itself", connector: "A connection" }
/** "Advice: Dates and clocks". */
export const titleOf = ({ title, made }: Pick<Wish, "title" | "made">): string => (made ? `${KIND[made.kind]}: ${title}` : title)

const times = (n: number): string => (n === 1 ? "once" : `${n} times`)
export function missedOf({ times: often, tasks }: Pick<Wish, "times" | "tasks">): string {
  if (!often) return "You asked for it"
  return `Missed ${times(often)}, in ${tasks === 1 ? "one task" : `${tasks} tasks`}`
}
const TRIAL: Record<string, string> = { better: "It helped on finished tasks", same: "It made no difference on finished tasks", worse: "It made finished tasks worse", unclear: "The trial does not show whether it helps" }
export const trialOf = ({ made }: Pick<Wish, "made">): string => (made?.trial ? TRIAL[made.trial]! : "")

const STATE: Record<Wish["state"], { mark: State; says: string }> = {
  collecting: { mark: "todo", says: "Nothing is made yet" },
  making: { mark: "working", says: "Somebody makes it now" },
  trying: { mark: "in_review", says: "It is tried on finished tasks now" },
  waiting: { mark: "waiting", says: "Waits for your yes" },
  in: { mark: "done", says: "In use" },
  refused: { mark: "canceled", says: "You said no" },
  put_aside: { mark: "canceled", says: "Put aside" },
  taken_out: { mark: "canceled", says: "Taken out" },
}
export const markOf = ({ state }: Pick<Wish, "state">): State => STATE[state].mark
export const nowOf = ({ state }: Pick<Wish, "state">): string => STATE[state].says
/** The line below its title: where it is, and the reason for that. */
export function saysOf(wish: Wish): string {
  const reason = wish.state === "collecting" ? missedOf(wish) : trialOf(wish)
  return sentences(nowOf(wish), reason)
}
/** What waits for somebody first, then what goes on, then what is in use, and what is over at the end. */
const ORDER: Wish["state"][] = ["waiting", "trying", "making", "collecting", "in", "taken_out", "refused", "put_aside"]
export const inOrder = (all: readonly Wish[]): Wish[] => [...all].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))

/** "Offered 40 times, opened 12 times, and 9 times in work that went in." */
export function useOf({ offered, opened, helped }: Pick<Usage, "offered" | "opened" | "helped">): string {
  if (!offered) return "Nobody was offered it yet"
  return `Offered ${times(offered)}, opened ${opened ? times(opened) : "never"}${opened ? `, and ${helped ? times(helped) : "never"} in work that went in` : ""}`
}
