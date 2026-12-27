// What a change is, in words: how far it got, and what whoever made it said about it.

import type { Item, Output } from "../calls"
import type { State } from "../states"

export type Change = Item<"changes.list">
type Try = Pick<Item<"attempts.list">, "id" | "step" | "outcome" | "detail">
type Stands = { state: State; says: string }

const IS: Record<Change["state"], Stands> = {
  in_review: { state: "in_review", says: "Somebody else reads it before it counts" },
  "waits-for-yes": { state: "waiting", says: "Waits for your yes" },
  merged: { state: "done", says: "In the project" },
  refused: { state: "wrong", says: "Sent back" },
  withdrawn: { state: "canceled", says: "Put aside" },
}

/** How far a change got. One that nobody has read yet does not say that somebody reads it. */
export function standsChange({ state, judges, files }: Pick<Change, "state" | "judges" | "files">): Stands {
  if (state !== "in_review") return IS[state]
  // The tests are written before the thing itself.
  if (files.length && files.every((file) => file.part === "tests")) return { state: "in_progress", says: "Only its tests are written so far" }
  const last = judges.at(-1)
  if (!last) return { state: "in_progress", says: "Nobody else has read it yet" }
  if (last.verdict === "running") return { state: "in_review", says: `${last.who.name} reads it now` }
  if (last.verdict === "rejected") return { state: "wrong", says: `${last.who.name} sent it back` }
  return IS.in_review
}

/** What the maker said about it at the end, the last time. "" while it is still at it. */
export function wordsOfMaker(tries: readonly Try[]): string {
  const made = tries.filter((each) => ["coder", "senior"].includes(each.step) && each.outcome === "accepted")
  return made.sort((a, b) => b.id - a.id)[0]?.detail ?? ""
}

type Checked = Pick<Output<"tasks.get">["handoffs"][number], "commands">
/** The checks that ran by themselves, as the factory saw them end. Null: none is on the record. */
export function checksOf(handoffs: readonly Checked[]): { ran: number; bad: number } | null {
  // The newest comes first, and only its checks count: the ones before ran for lines that are not there any more.
  const last = handoffs.find((each) => each.commands.length)
  return last ? { ran: last.commands.length, bad: last.commands.filter((each) => each.exit !== 0).length } : null
}

/** The name of a file without its folder. */
export const nameOfFile = (path: string): string => path.slice(path.lastIndexOf("/") + 1)
