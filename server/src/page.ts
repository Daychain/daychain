// A long list in parts, as every operation that lists gives it.

import { no } from "./no"

type Page<T> = { items: T[]; next: string | null; mark: string | null }
/** `after` is the `next` of the part before. It says how many were given already, so a list that grows at its front may show one of them again and never leaves one out. */
export function pageOf<T>(all: readonly T[], { after, limit = 50 }: { after?: string; limit?: number }): Page<T> {
  const found = after === undefined ? 0 : /^p_(\d{1,9})$/.exec(after)?.[1]
  const from = found === undefined ? no("wrong", "That is not a part of this list. Give the `next` of the last answer.", { at: "after" }) : Number(found)
  const items = all.slice(from, from + limit)
  return { items, next: from + items.length < all.length ? `p_${from + items.length}` : null, mark: null }
}
