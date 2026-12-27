// The log of actions: every command that anybody gave to the engine, and what
// it answered. Refused ones too.

import type { Millis, Principal } from "../contract"
import { part, type Book, type Place, type Row } from "./record"

export type Said = { id: number; at: Millis; by: Principal; kind: string; /** What was given along. Null when it was too long to be kept whole; `cut` has its beginning then. */ action: unknown; cut: string | null; ok: boolean; says: string }

export const commands = (book: Book, place: Place): Said[] => {
  const { where, order, value } = part("id", place)
  return book.all(`SELECT * FROM command WHERE ${where} ORDER BY ${order} LIMIT ?`, value, place.limit).map(said)
}

function said({ id, at, actor, kind, body, ok, note }: Row): Said {
  let action: unknown = null, cut: string | null = null
  try { action = JSON.parse(body) } catch { cut = body }
  return { id, at, by: actor, kind, action, cut, ok: !!ok, says: note }
}
