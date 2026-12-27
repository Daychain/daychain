// What all parts of a review share: the change, the notes on it, and where the reader is.

import { createContext, useContext } from "react"
import type { Id } from "@protocol"
import type { Item } from "../calls"
import type { Change } from "../goal/made"
import type { Store } from "../store"
import { placeOf, type Draft, type Notes, type Sent } from "./notes"

export type Remark = Item<"comments.list">

/** One thing that stands under a line: a note that waits, one that was sent, or what the service has. */
export type Entry = { is: "draft"; note: Draft } | { is: "sent"; note: Draft; at: number } | { is: "remark"; remark: Remark; answers: readonly Remark[] }

/** The line somebody is at, and the others up to where they began with Shift. */
export type Cursor = { file: string; row: string; range: ReadonlySet<string>; /** A key brought the reader here, so it is said aloud. */ byKey: boolean }

type Named = { id: Id; name: string }

export type Desk = {
  project: Id
  change: Change
  /** Who made it, by name. "" when the record does not say so. */
  maker: string
  notes: Notes
  /** Everybody in the project. A remark says by id who heard of it. */
  team: readonly Named[]
  /** Whether this person may write notes here. */
  may: boolean
  /** What stands where: `file`, or `file` and the name of a line with a line break between them. "" is all of the change. */
  entries: ReadonlyMap<string, readonly Entry[]>
  cursor: Store<Cursor | null>
  /** The words that somebody looks for in the lines. */
  find: string
}

export const DeskContext = createContext<Desk | null>(null)
export const useDesk = (): Desk => useContext(DeskContext)!

export const NOTHING: readonly Entry[] = []
export const entryKey = (file: string | null, spot: string | null): string => (file === null ? "" : spot === null ? file : `${file}\n${spot}`)
export const entriesAt = (desk: Desk, file: string | null, spot: string | null): readonly Entry[] => desk.entries.get(entryKey(file, spot)) ?? NOTHING

/**
 * Who heard of a remark at once, by name. The service writes "coder-2, attempt 118; reviewer-1, attempt 121", because a remark
 * outlives the team. Null: nobody was at it.
 */
export function heardBy(told: string | null, team: readonly Named[]): string | null {
  if (!told) return null
  const ids = [...new Set(told.split(";").map((each) => each.split(",")[0]!.trim()))]
  const names = ids.map((id) => team.find((one) => one.id === id)?.name)
  return names.length && names.every((name) => name !== undefined) ? names.join(names.length === 2 ? " and " : ", ") : "Whoever was at it"
}

/** Lays notes and remarks where they belong. A note that the service gives back already is not shown twice. */
export function layEntries(notes: readonly Draft[], sent: Sent | null, remarks: readonly Remark[]): Map<string, Entry[]> {
  const all = new Map<string, Entry[]>()
  const put = (file: string | null, spot: string | null, entry: Entry) => {
    const key = entryKey(file, spot)
    const there = all.get(key)
    if (there) there.push(entry)
    else all.set(key, [entry])
  }
  const answers = new Map<Id, Remark[]>()
  const known = new Set(remarks.map((remark) => remark.id))
  for (const remark of remarks) if (remark.replyTo && known.has(remark.replyTo)) answers.set(remark.replyTo, [...(answers.get(remark.replyTo) ?? []), remark])
  // An answer to an answer stands below the first one, in the order they were written.
  const below = (id: Id): Remark[] => (answers.get(id) ?? []).flatMap((remark) => [remark, ...below(remark.id)])
  for (const remark of remarks) {
    if (remark.replyTo && known.has(remark.replyTo)) continue
    put(remark.file, remark.file !== null && remark.line !== null ? `n${remark.line}` : null, { is: "remark", remark, answers: below(remark.id).sort((a, b) => a.at - b.at) })
  }
  for (const note of sent?.back ?? []) if (!remarks.some((remark) => remark.file === note.file && remark.body.includes(note.text.trim()))) put(note.file, placeOf(note), { is: "sent", note, at: sent!.at })
  for (const note of notes) put(note.file, placeOf(note), { is: "draft", note })
  return all
}

/** How many notes stand in a file, on its lines and on all of it. */
export function notesIn(entries: Desk["entries"], file: string): number {
  let count = 0
  for (const [key, all] of entries) if (key === file || key.startsWith(`${file}\n`)) count += all.length
  return count
}
