// The notes that somebody writes while reading a change. Until they are sent they are only here: kept like every unsent text,
// so they are there again after a reload and in another window. One press sends them all.

import { useCallback, useMemo, useState } from "react"
import type { DiffLine } from "../diff"
import { useFactory } from "../here"
import { usePick } from "../remember"
import { own, useStore } from "../store"
import { spotOf } from "./pairs"
import type { Kept } from "./since"

export type Spot = {
  /** Null: the note is about all of the change. */
  file: string | null
  /** The lines it is about, by the numbers of their side. Null: it is about the whole file. */
  from: number | null
  to: number | null
  /** They are lines that were taken away. */
  old: boolean
  /** The nearest line that is still there. The service only knows lines of the file as it is now. */
  near: number
  /** What stands there, for a note on something that is not there any more. */
  quote: string
}
export type Draft = Spot & {
  id: string
  text: string
  /** Somebody is writing it. */
  open: boolean
}

export const WHOLE: Spot = { file: null, from: null, to: null, old: false, near: 1, quote: "" }
export const onFile = (file: string): Spot => ({ ...WHOLE, file })
/** A note on one line, or on all lines from one to another of the same side. */
export function onLines(file: string, from: DiffLine, to: DiffLine, near: number): Spot {
  const old = to.new === null
  const number = (line: DiffLine) => (old ? line.old : line.new) ?? (old ? to.old : to.new)!
  const [first, last] = [number(from), number(to)].sort((a, b) => a - b) as [number, number]
  return { file, from: first, to: last, old, near: old ? Math.max(1, near) : last, quote: to.text.trim().slice(0, 120) }
}

/** Under which line a note stands: the name of the line as `pairs.ts` gives it. Null: at the head of its file. */
export const placeOf = ({ to, old }: Pick<Spot, "to" | "old">): string | null => (to === null ? null : spotOf(old ? { old: to, new: null } : { old: null, new: to }))
export const sameSpot = (a: Spot, b: Spot): boolean => a.file === b.file && a.from === b.from && a.to === b.to && a.old === b.old

/** What a note is about, in words: "Line 26", "Lines 26 to 29", "Line 9, which was taken away". */
export function aboutOf({ file, from, to, old }: Spot): string {
  if (file === null) return "All of the change"
  if (to === null) return "All of this file"
  const lines = from === to ? `Line ${to}` : `Lines ${from} to ${to}`
  return old ? `${lines}, ${from === to ? "which was" : "which were"} taken away` : lines
}

/** A note as the service takes it. What it has no field for stands in the words, so that whoever reads it knows. */
export function saidOf(note: Draft): { file?: string; line?: number; text: string } {
  const text = note.text.trim()
  if (note.file === null) return { text }
  if (note.to === null) return { file: note.file, text }
  if (note.old) return { file: note.file, line: note.near, text: `About ${note.from === note.to ? "a line that was" : "lines that were"} taken away here (“${note.quote}”): ${text}` }
  return { file: note.file, line: note.to, text: note.from === note.to ? text : `Lines ${note.from} to ${note.to}: ${text}` }
}

const isText = (value: unknown): value is string => typeof value === "string"
const isNumber = (value: unknown): value is number | null => value === null || typeof value === "number"
function isDraft(value: unknown): value is Draft {
  const it = value as Draft | null
  return !!it && typeof it === "object" && isText(it.id) && isText(it.text) && isText(it.quote) && (it.file === null || isText(it.file)) && isNumber(it.from) && isNumber(it.to) && typeof it.near === "number" && typeof it.old === "boolean" && typeof it.open === "boolean"
}
/** What was kept, or nothing when it is no list of notes. */
export function readNotes(kept: string): readonly Draft[] {
  if (!kept) return []
  try {
    const all: unknown = JSON.parse(kept)
    return Array.isArray(all) ? all.filter(isDraft) : []
  } catch {
    return []
  }
}

let made = 0
export const newDraft = (spot: Spot): Draft => ({ ...spot, id: `${Date.now().toString(36)}-${(made++).toString(36)}`, text: "", open: true })

export type Notes = ReturnType<typeof useNotes>
export function useNotes(project: string, change: string) {
  const { memory } = useFactory()
  const key = `${project}/review/${change}/notes`
  const kept = useStore(memory.drafts, (all) => own(all, key) ?? "")
  const notes = useMemo(() => readNotes(kept), [kept])
  /** A field that nobody wrote in yet. It is nothing unsent, so it is not kept. */
  const [blank, setBlank] = useState<Draft | null>(null)

  const put = useCallback(
    (by: (all: readonly Draft[]) => readonly Draft[]) => {
      const next = by(readNotes(own(memory.drafts.get(), key) ?? "")).filter((note) => note.text)
      memory.setDraft(key, next.length ? JSON.stringify(next) : "")
    },
    [memory, key],
  )

  return useMemo(
    () => ({
      all: blank && !notes.some((note) => note.id === blank.id) ? [...notes, blank] : notes,
      /** Opens a field at a place. One that is open there already goes on. */
      write(spot: Spot, text = "") {
        const there = notes.find((note) => note.open && sameSpot(note, spot)) ?? (blank && sameSpot(blank, spot) ? blank : null)
        if (there) return
        const note = { ...newDraft(spot), text }
        if (text) put((all) => [...all, note])
        else setBlank(note)
      },
      type(id: string, text: string) {
        const fresh = blank?.id === id ? blank : null
        if (fresh && !text) return
        put((all) => (all.some((note) => note.id === id) ? all.map((note) => (note.id === id ? { ...note, text } : note)) : fresh ? [...all, { ...fresh, text }] : all))
        // An emptied field stays open until somebody closes it.
        const was = notes.find((note) => note.id === id)
        setBlank(text ? null : was ? { ...was, text: "" } : null)
      },
      /** The note is written. It waits with the others. */
      keep: (id: string) => put((all) => all.map((note) => (note.id === id ? { ...note, open: false, text: note.text.trim() } : note))),
      edit: (id: string) => put((all) => all.map((note) => (note.id === id ? { ...note, open: true } : note))),
      drop(id: string) {
        if (blank?.id === id) setBlank(null)
        put((all) => all.filter((note) => note.id !== id))
      },
      /** Those that arrived. What somebody wrote meanwhile stays. */
      gone: (ids: ReadonlySet<string>) => put((all) => all.filter((note) => !ids.has(note.id))),
    }),
    [notes, blank, put],
  )
}

/** What was sent last from this device: how the change was then, and the notes that the service does not give back by itself. */
export type Sent = { at: number; seen: string; kept: Kept; back: readonly Draft[] }
const isSent = (value: unknown): value is Sent | null => {
  const it = value as Sent | null
  return it === null || (typeof it === "object" && typeof it.at === "number" && isText(it.seen) && !!it.kept && typeof it.kept === "object" && Array.isArray(it.back) && it.back.every(isDraft))
}
export const useSent = (project: string, change: string) => usePick<Sent | null>(`${project}/review/${change}/sent`, null, isSent)

const isSeen = (value: unknown): value is Record<string, string> => !!value && typeof value === "object" && Object.values(value).every(isText)
/** Which files somebody has read on this device, each with the mark of what it was then. */
export const useSeenFiles = (project: string, change: string) => usePick<Record<string, string>>(`${project}/review/${change}/files`, NOTHING, isSeen)
const NOTHING: Record<string, string> = {}
