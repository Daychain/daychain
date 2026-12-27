// What the factory remembers, for whoever wants to look through it. The files
// are the truth and git keeps every version of them, so nothing is kept twice.

import type { Id, MemoryKind } from "../contract"
import { type Note, noted, type Older, versionsOf } from "../memory/versions"
import type { MemoryStore } from "../memory/store"

export type { Note, Older }

/** The best of what words find. Whoever needs more has to say more exactly what is meant. */
const FOUND = 100

export function memories(o: { store: MemoryStore; dir: string }) {
  return {
    /** With words the best first, otherwise the newest. Null when the note `after` is not in this list any more. */
    find({ find, kind, after, limit }: { find?: string | undefined; kind?: MemoryKind | undefined; after?: Id | undefined; limit: number }): Note[] | null {
      const all = find?.trim() ? o.store.search(find, { scope: [], limit: FOUND, kind }) : o.store.all().filter(entry => kind === undefined || entry.kind === kind)
      const at = after === undefined ? 0 : all.findIndex(entry => entry.id === after) + 1
      return after !== undefined && !at ? null : all.slice(at, at + limit).map(noted)
    },
    async get(id: Id): Promise<{ note: Note; earlier: Older[] } | null> {
      const entry = o.store.read(id)
      return entry && { note: noted(entry), earlier: (await versionsOf(o, entry)).map(({ content: _, ...older }) => older) }
    },
  }
}
