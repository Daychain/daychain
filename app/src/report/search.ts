// Finds the part of a page that answers a question. Everything happens here in the app: a question goes nowhere.

/** One part of a page, from its heading to the next. */
export type Part<Page extends string = string> = { page: Page; id: string; title: string; level: number; text: string }
export type Found<T> = { it: T; score: number }

export const slugOf = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")

/** `**bold**`, `code` and links as plain words. */
export const plain = (text: string): string =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`|~~)/g, "")
    .replace(/(^|\s)[*_](\S.*?\S)[*_](?=\s|[.,;:]|$)/g, "$1$2")
    .replace(/<!--[\s\S]*?-->/g, "")

export function partsOf<Page extends string>(page: Page, markdown: string): Part<Page>[] {
  const parts: Part<Page>[] = []
  let fenced = false
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    const heading = fenced ? null : /^(#{1,3}) +(.+?)\s*$/.exec(line)
    if (heading) {
      const title = plain(heading[2]!)
      const same = parts.filter((part) => part.id === slugOf(title) || part.id.startsWith(`${slugOf(title)}--`)).length
      parts.push({ page, id: same ? `${slugOf(title)}--${same + 1}` : slugOf(title), title, level: heading[1]!.length, text: "" })
    } else if (parts.length) parts.at(-1)!.text += `${line}\n`
  }
  return parts.map((part) => ({ ...part, text: part.text.trim() }))
}

/** Words that stand in every question and say nothing about it. */
const EMPTY = new Set("a an and are as at be but by can could did do does for from get go has have how i if in into is it its me my no not of on or our should so than that the their them then there they this to too up us was we what when where which who why will with would you your".split(" "))
/** What people call something, and what it is called here. */
const MEANS: Record<string, string> = { cost: "limit", costs: "limit", price: "limit", money: "limit", spend: "limit", budget: "limit", password: "vault", passwords: "vault", secret: "vault", token: "vault", undo: "back", rollback: "back", revert: "back", mobile: "phone", iphone: "phone", shortcut: "keyboard", shortcuts: "keyboard", bug: "report", broken: "report", colleague: "colleagues", invite: "somebody", share: "somebody", deploy: "live", publish: "live", release: "live", halt: "stop", pause: "stop", test: "proven", tested: "proven", sure: "proven", window: "pages", split: "pages", offline: "answer", down: "answer" }

/** Close enough to find "going", "goes" and "go" with each other. */
export const stem = (word: string): string => (word.length > 4 ? word.replace(/(?:ing|ed|es|s|ly)$/, "") : word)
export function wordsIn(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(stem)
}
/** The words of a question that count. Each stands with what else it can be called. */
export function askedFor(question: string): string[][] {
  const all = question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const telling = all.filter((word) => !EMPTY.has(word))
  return [...new Set(telling)].map((word) => [stem(word), ...(MEANS[word] ? [stem(MEANS[word])] : [])])
}

type Entry<T> = { it: T; title: string[]; text: Map<string, number>; length: number; weight: number }
/** `weight`: above 1 for what is written for everybody. */
export function indexOf<T>(all: readonly T[], of: (it: T) => { title: string; text: string; weight?: number }): Entry<T>[] {
  return all.map((it) => {
    const { title, text, weight = 1 } = of(it)
    const counts = new Map<string, number>()
    const words = wordsIn(text)
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1)
    return { it, title: wordsIn(title), text: counts, length: words.length, weight }
  })
}

/** While somebody still types, the last word can be the beginning of one. */
const hits = (word: string, asked: string, open: boolean): boolean => word === asked || (open && asked.length > 2 && word.startsWith(asked))

/** The best first. At least half of what was asked for has to be there. A rare word says more than one that is everywhere. */
export function search<T>(question: string, index: readonly Entry<T>[], most = 8): Found<T>[] {
  const asked = askedFor(question)
  if (!asked.length || !index.length) return []
  const found = index.map((entry) => ({ entry, score: 0, words: 0 }))
  asked.forEach((ways, i) => {
    const open = i === asked.length - 1 && !/\s$/.test(question)
    const each = index.map(({ title, text }) => {
      const inTitle = title.some((word) => ways.some((way) => hits(word, way, open)))
      let times = 0
      for (const way of ways) if (open) for (const [word, count] of text) times += hits(word, way, true) ? count : 0
      else times += text.get(way) ?? 0
      return { inTitle, times }
    })
    const having = each.filter(({ inTitle, times }) => inTitle || times).length
    if (!having) return
    const rare = Math.log(1 + index.length / having)
    each.forEach(({ inTitle, times }, at) => {
      if (!inTitle && !times) return
      found[at]!.words += 1
      found[at]!.score += index[at]!.weight * rare * ((inTitle ? 4 : 0) + Math.min(times, 5) / (1 + index[at]!.length / 400))
    })
  })
  return found
    .filter(({ words }) => words * 2 >= asked.length && words > 0)
    .sort((a, b) => b.words - a.words || b.score - a.score)
    .slice(0, most)
    .map(({ entry, score }) => ({ it: entry.it, score }))
}

/** The sentence of a part that has most of what was asked for, and is no table and no program. */
export function sentenceFor(question: string, text: string): string {
  const asked = askedFor(question).flat()
  const lines = text.replace(/```[\s\S]*?(?:```|$)/g, "").split("\n").filter((line) => !/^\s*[|┌│└├]/.test(line))
  const sentences = plain(lines.join("\n").replace(/^\s*(?:[-*>]|\d+\.)\s+/gm, "")).replace(/\s*\n\s*\n\s*/g, "\u2029").replace(/\s+/g, " ").split(/\u2029|(?<=[.!?])\s+(?=\p{Lu})/u).map((each) => each.trim()).filter((each) => each.length > 12)
  const best = sentences.map((sentence) => ({ sentence, count: new Set(wordsIn(sentence).filter((word) => asked.includes(word))).size })).reduce((a, b) => (b.count > a.count ? b : a), { sentence: sentences[0] ?? "", count: 0 }).sentence
  return best.length > 180 ? `${best.slice(0, best.lastIndexOf(" ", 178))}…` : best
}
