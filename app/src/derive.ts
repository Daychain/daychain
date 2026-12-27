// Small views over the state: what is newest, what is open, what fits the words, and how a list stays still.

import type { Task, Workstream } from "@protocol"

/** Newest change first; equal times fall back to the id so the order never flickers. */
export function byRecent(a: Task, b: Task): number {
  return b.updated - a.updated || a.id.localeCompare(b.id, undefined, { numeric: true })
}

/** Tasks that still need work. */
export function unfinished(workstream: Workstream): number {
  const { todo, in_progress, in_review } = workstream.counts
  return todo + in_progress + in_review
}

/** Matches every word of the query somewhere in the text, in any order. */
export function matches(query: string, ...fields: string[]): boolean {
  const text = fields.join(" ").toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

export type Layout<G extends string> = { group: G; ids: string[] }[]

/**
 * Keeps a list still while someone points at it or has the focus in it. Rows stay in
 * the group and place they had; rows that are gone leave; new rows join the end of the
 * group they belong to. When the hold ends the caller simply uses the fresh layout.
 */
export function holdLayout<G extends string>(held: Layout<G>, fresh: Layout<G>): Layout<G> {
  const alive = new Set(fresh.flatMap((group) => group.ids))
  const placed = new Set(held.flatMap((group) => group.ids))
  const next = held.map((group) => ({ group: group.group, ids: group.ids.filter((id) => alive.has(id)) }))
  for (const group of fresh) {
    const added = group.ids.filter((id) => !placed.has(id))
    if (!added.length) continue
    const target = next.find((each) => each.group === group.group)
    if (target) target.ids.push(...added)
    else next.splice(fresh.indexOf(group), 0, { group: group.group, ids: added })
  }
  return next.filter((group) => group.ids.length)
}
