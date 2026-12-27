// Finding a setting by the words that people use. The map is searched as the command searches it, and beside it what is no
// setting of the map: the look of the app, the alerts, and whole pages.

import { findSettings, slips } from "../../../extend/src/settings/find"
import { LOOK } from "../look"
import { settingOf, type Setting } from "./map"
import { PLACES, type Place, type PlaceId } from "./places"

/** Something with a row of its own that is not in the map. Its page draws it, and the search draws the same row. */
export type Extra = { id: string; title: string; place: PlaceId; words: string }
export const EXTRAS: readonly Extra[] = [
  ...LOOK.map(({ part, title, does, words }): Extra => ({ id: `look.${part}`, title, place: "look", words: `${does} ${words}` })),
  { id: "alerts.quiet", title: "Quiet hours", place: "alerts", words: "quiet silent night sleep disturb mute from until morning evening" },
  { id: "alerts.question", title: "When a question waits for you", place: "alerts", words: "tell notify notification alert question decision" },
  { id: "alerts.goal-done", title: "When a goal is finished", place: "alerts", words: "tell notify notification alert finished done ready" },
  { id: "alerts.trouble", title: "When something does not work", place: "alerts", words: "tell notify notification alert trouble broken stuck error" },
  { id: "alerts.limit", title: "When a limit is near", place: "alerts", words: "tell notify notification alert limit budget money warn" },
  { id: "alerts.message", title: "When somebody writes to you", place: "alerts", words: "tell notify notification alert message talk chat mention" },
  { id: "alerts.release", title: "When something went live", place: "alerts", words: "tell notify notification alert live release version published" },
]

/**
 * Questions that are made of small words only. The search of the map leaves such words out, because in a longer question they
 * say nothing; alone they are all there is.
 */
const ASKED: readonly [question: RegExp, settings: readonly string[]][] = [
  [/^how much\b/, ["budgets.dayUsd", "budgets.goalUsd", "budgets.taskUsd"]],
  [/^how many\b/, ["limits.slots", "limits.attemptsPerModel"]],
  [/^who (may|can)\b/, ["people/<person>/role", "people.decide"]],
  [/^how long\b/, ["budgets.attemptMinutes", "<project>/limits.minutes"]],
]

export type Hit = { kind: "setting"; entry: Setting } | { kind: "extra"; extra: Extra }
export type Found = { pages: Place[]; hits: Hit[]; more: Place[] }

const split = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** The same word, its beginning, or one slip of the finger. */
const near = (asked: string, word: string): boolean => word.startsWith(asked) || (asked.length > 3 && asked.startsWith(word) && word.length > 3) || (asked.length > 3 && asked[0] === word[0] && slips(asked, word, 1) <= 1)
const has = (asked: readonly string[], text: string): boolean => {
  const words = split(text)
  return asked.every((each) => words.some((word) => near(each, word)))
}

export function find(text: string): Found {
  const asked = split(text)
  if (!asked.length) return { pages: [], hits: [], more: [] }
  const plain = asked.join(" ")
  const first = ASKED.find(([question]) => question.test(plain))
  const early = (first?.[1] ?? []).flatMap((key) => settingOf(key) ?? [])
  const extras = EXTRAS.filter(({ title, words }) => has(asked, `${title} ${words}`))
  // A row whose name begins like this comes before one that only has the word somewhere.
  const named = extras.filter(({ title }) => has(asked, title) && title.toLowerCase().startsWith(asked[0]!))
  const map = findSettings(text).filter((entry) => entry.key !== "look.theme" && entry.key !== "alerts.about")
  const hits: Hit[] = [
    ...early.map((entry): Hit => ({ kind: "setting", entry })),
    ...named.map((extra): Hit => ({ kind: "extra", extra })),
    ...extras.filter((each) => !named.includes(each) && !map.length).map((extra): Hit => ({ kind: "extra", extra })),
    ...map.filter((entry) => !early.includes(entry)).map((entry): Hit => ({ kind: "setting", entry })),
    ...extras.filter((each) => !named.includes(each) && map.length).map((extra): Hit => ({ kind: "extra", extra })),
  ]
  const pages = PLACES.filter(({ title }) => has(asked, title))
  return { pages, hits, more: PLACES.filter((each) => !pages.includes(each) && has(asked, `${each.title} ${each.words}`)) }
}
