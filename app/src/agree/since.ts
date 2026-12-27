// What is different from the list that was there before, so that nobody has to read all of it a second time.

type Titled = { id: string; title: string }
export type Since = {
  /** Points that were not there before, by their ids. */
  fresh: ReadonlySet<string>
  /** Points that read differently, with the words from before. */
  was: ReadonlyMap<string, string>
  /** What does not stand in it any more. */
  gone: readonly string[]
}

export const plain = (text: string): string => text.toLowerCase().replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim()
const wordsOf = (text: string): Set<string> => new Set(plain(text).match(/[\p{L}\p{N}]+/gu) ?? [])

/** Whether two titles are about the same thing. Whoever writes a list again also numbers it again, so the number alone says nothing. */
function alike(a: string, b: string): boolean {
  const [one, other] = [wordsOf(a), wordsOf(b)]
  const both = [...one].filter((word) => other.has(word)).length
  return both >= 0.5 * Math.min(one.size, other.size) && both > 1
}

export function sinceThen(before: readonly Titled[], now: readonly Titled[]): Since {
  const same = new Set(now.map(({ title }) => plain(title)))
  const left = before.filter(({ title }) => !same.has(plain(title)))
  const had = new Set(before.map(({ title }) => plain(title)))
  const was = new Map<string, string>()
  const fresh = new Set<string>()
  for (const { id, title } of now) {
    if (had.has(plain(title))) continue
    const at = left.findIndex((each) => each.id === id && alike(each.title, title))
    const found = at === -1 ? left.findIndex((each) => alike(each.title, title)) : at
    if (found === -1) fresh.add(id)
    else was.set(id, left.splice(found, 1)[0]!.title)
  }
  return { fresh, was, gone: left.map(({ title }) => title) }
}

/** What a person sent back, to be looked for in the next list. `of` is the mark of the list that it was about. */
export type Wanted = { of: string; words: string[] }
export const isWanted = (value: unknown): value is Wanted | null =>
  value === null || (typeof (value as Wanted | undefined)?.of === "string" && Array.isArray((value as Wanted).words) && (value as Wanted).words.every((word) => typeof word === "string"))

/** The own words that do not stand in the new list as they were written. Somebody may have put them differently, and only the person can say whether that is the same. */
export const notIn = (words: readonly string[], lines: readonly string[]): string[] => words.filter((word) => !lines.some((line) => plain(line) === plain(word)))
