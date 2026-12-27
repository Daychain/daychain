// A list of points that a person changes before agreeing with it, and what the foreman is told about the changes.

/** `was` is the point as it was written. Null: the person added it. */
export type Point = { key: string; was: string | null; text: string }
/** What the person changed, kept with the list that it is about. `of` is the mark of that list. */
export type Draft = { of: string; points: Point[]; more: string }

export const isDraft = (value: unknown): value is Draft | null =>
  value === null ||
  (!!value && typeof value === "object" && typeof (value as Draft).of === "string" && typeof (value as Draft).more === "string" && Array.isArray((value as Draft).points) &&
    (value as Draft).points.every((point) => !!point && typeof point.key === "string" && typeof point.text === "string" && (point.was === null || typeof point.was === "string")))

type Written = { id: string; title: string }
export const pointsOf = (list: readonly Written[]): Point[] => list.map(({ id, title }) => ({ key: id, was: title, text: title }))

/**
 * What stands in the fields now. When the list was written again meanwhile, the person reads the new one, and what was
 * typed in own words is still there: `carried` says that it came from before.
 */
export function draftNow(list: readonly Written[], of: string, draft: Draft | null): Draft & { carried: boolean } {
  if (draft?.of === of) return { ...draft, carried: false }
  const mine = draft?.points.filter(({ was, text }) => was === null && text.trim()) ?? []
  return { of, points: [...pointsOf(list), ...mine], more: draft?.more ?? "", carried: draft !== null }
}

const line = (text: string): string => text.replace(/\s+/g, " ").trim()

/** What is different from the list as it was written. An empty point is one that was taken away. */
export function changesIn(list: readonly Written[], points: readonly Point[]): { changed: { from: string; to: string }[]; gone: string[]; added: string[] } {
  const kept = new Map(points.filter(({ was, text }) => was !== null && line(text)).map((point) => [point.key, line(point.text)]))
  return {
    changed: list.flatMap(({ id, title }) => (kept.has(id) && kept.get(id) !== line(title) ? [{ from: line(title), to: kept.get(id)! }] : [])),
    gone: list.filter(({ id }) => !kept.has(id)).map(({ title }) => line(title)),
    added: points.filter(({ was, text }) => was === null && line(text)).map(({ text }) => line(text)),
  }
}
export const isChanged = ({ changed, gone, added }: ReturnType<typeof changesIn>): boolean => changed.length + gone.length + added.length > 0

/** The most the service takes. */
export const NOTE_MOST = 4_000
/** The changes as a note, for whoever writes the next list. */
export const noteOf = ({ changed, gone, added }: ReturnType<typeof changesIn>): string =>
  [
    "Write the list again, with these changes and otherwise as it is:",
    ...changed.map(({ from, to }) => `- In place of “${from}”: “${to}”`),
    ...gone.map((title) => `- Leave out: “${title}”`),
    ...added.map((title) => `- Add: “${title}”`),
  ].join("\n")
