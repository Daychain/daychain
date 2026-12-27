// Finds a setting by the words that people use, also with a slip of the finger.
// Only the map is searched, on this machine.

import { type Setting, settings, works } from "../../settings"

/** Words that stand in every question and say nothing about which setting it is. */
const SMALL = new Set("a an and are be can do does for get give how i if in is it its let many may me much my not of on one or our set should so that the their them there these they this to turn want we what when where which who will with you your change setting settings".split(" "))
const split = (text: string): string[] => text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** The same word with another ending: "limits" and "limited" are near "limit". */
const stem = (word: string): string => (word.length > 4 ? word.replace(/(?:ies|ing|ed|es|s)$/, "") : word)

/** How many slips lie between two words. Two letters that changed places are one. */
export function slips(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1
  let last: number[] = [], row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j]!, last[j - 2]! + 1)
    }
    last = row; row = next
  }
  return row[b.length]!
}

/** 1 for the same word, less for a part of it or a slip, 0 for another one. */
function near(asked: string, word: string): number {
  if (asked === word) return 1
  if (stem(asked) === stem(word)) return 0.9
  if (asked.length >= 3 && word.startsWith(asked)) return 0.7
  const most = asked.length >= 8 ? 2 : asked.length >= 4 ? 1 : 0
  return most && asked[0] === word[0] && slips(asked, word, most) <= most ? 0.6 : 0
}

const known = settings.map(setting => ({ setting, places: ([[setting.title, 5], [setting.words, 3], [setting.key.replace(/<\w+>/g, ""), 3], [setting.says, 1.5], [setting.does, 1]] as const).map(([text, worth]) => ({ worth, words: [...new Set(split(text))] })) }))

/** Best first. The words have to be found somewhere. What works comes before what does nothing yet. */
export function findSettings(words: string): Setting[] {
  const all = split(words), asked = all.filter(word => !SMALL.has(word)), exact = settings.filter(({ key }) => key.toLowerCase() === words.trim().toLowerCase())
  if (!asked.length) return exact
  const found = known.flatMap(({ setting, places }) => {
    // In a longer question one word in three may be about something else.
    let score = 0, miss = Math.floor(asked.length / 3)
    for (const word of asked) {
      const best = Math.max(...places.map(place => place.worth * Math.max(0, ...place.words.map(other => near(word, other)))))
      if (!best && miss-- <= 0) return []
      score += best
    }
    return [{ setting, score: score * (works(setting) ? 1 : 0.5) }]
  })
  const list = found.sort((a, b) => b.score - a.score).map(item => item.setting)
  return [...exact, ...list.filter(setting => !exact.includes(setting))]
}
