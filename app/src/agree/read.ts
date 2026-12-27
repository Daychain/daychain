// What a person agrees with, read from what the factory gives: the list itself, and the text of the question about it. There
// are two forms of that text. The older one has the points and what the wish left open. The newer one also says who does each
// thing, what will not be there and what is not promised. A list that says these things itself is believed before its text.

import type { Output } from "../calls"

type Contract = NonNullable<Output<"goals.get">["contract"]>
type Assertion = Contract["assertions"][number]

/** What the newer form adds. Null and left out are the same: this factory does not say it. */
type Added = { assumed?: readonly string[] | null; absent?: readonly string[] | null; left?: readonly Left[] | null }
export type Left = { title: string; why: string }
/** One point as it was written. `who` does it: "Your customers", "You". `given`: what the machine prepares before it is tried. */
export type Line = Pick<Assertion, "id" | "title" | "behaviour"> & Partial<Pick<Assertion, "surface" | "requires">> & { who?: string | null; given?: string | null }
/** The points, and the mark of that list. */
export type Written = Pick<Contract, "digest"> & Added & { assertions: readonly Line[] }

type Texts = {
  parts: { who: string | null; titles: string[] }[]
  assumed: string[]
  absent: string[]
  left: Left[]
  /** How many more points there are than those that the text names. */
  more: number
}

const HEADS = [
  [/^You left this open\b.*:$/, "assumed"],
  [/^This will not be there:$/, "absent"],
  [/^This is not promised:$/, "left"],
  [/^What it will do:$/, "points"],
] as const

/** The first full stop ends the title, and the reason comes after it. */
function leftOf(line: string): Left {
  const end = line.indexOf(". ")
  return end === -1 ? { title: line.replace(/\.$/, ""), why: "" } : { title: line.slice(0, end), why: line.slice(end + 2) }
}

/** The text of the question, taken apart. What stands under no known heading is left out: it is never taken for a point. */
export function textsIn(text: string): Texts {
  const texts: Texts = { parts: [], assumed: [], absent: [], left: [], more: 0 }
  // Without any heading the points come at once.
  let at: (typeof HEADS)[number][1] = "points"
  for (const line of text.split("\n").slice(1)) {
    const head = HEADS.find(([words]) => words.test(line))
    if (head) {
      at = head[1]
      continue
    }
    const said = /^[-·] (.+)$/.exec(line)?.[1]?.trim()
    if (at === "points") {
      const who = said === undefined ? /^(\S.*):$/.exec(line)?.[1] : undefined
      if (who) texts.parts.push({ who, titles: [] })
      if (said === undefined) continue
      const more = /^and (\d+) more$/.exec(said)
      if (more) texts.more = Number(more[1])
      else {
        if (!texts.parts.length) texts.parts.push({ who: null, titles: [] })
        texts.parts.at(-1)!.titles.push(said)
      }
    } else if (said) {
      if (at === "left") texts.left.push(leftOf(said))
      else texts[at].push(said)
    }
  }
  return texts
}

export type Part = { who: string | null; lines: readonly Line[] }
export type Agreement = { parts: readonly Part[]; assumed: readonly string[]; absent: readonly string[]; left: readonly Left[]; more: number }

/** A long title stands in the question with its end cut off. */
const names = (title: string, said: string): boolean => title === said || (/(…|\.\.\.)$/.test(said) && title.startsWith(said.replace(/(…|\.\.\.)$/, "").trimEnd()))

/** Everything together, the points by who does them. The owner of the factory comes last, after the people it is made for. */
export function agreementOf(list: Written, text: string | null): Agreement {
  const texts = text === null ? null : textsIn(text)
  const whoOf = (line: Line): string | null => line.who ?? texts?.parts.find(({ titles }) => titles.some((title) => names(line.title, title)))?.who ?? null
  const parts = new Map<string | null, Line[]>()
  for (const line of list.assertions) parts.set(whoOf(line), [...(parts.get(whoOf(line)) ?? []), line])
  const place = (who: string | null): number => (who === null ? 0 : who === "You" ? 2 : 1)
  return {
    parts: [...parts].map(([who, lines]) => ({ who, lines })).sort((a, b) => place(a.who) - place(b.who)),
    assumed: list.assumed ?? texts?.assumed ?? [],
    absent: list.absent ?? texts?.absent ?? [],
    left: list.left ?? texts?.left ?? [],
    more: Math.max(0, (texts?.more ?? 0) - Math.max(0, list.assertions.length - (texts?.parts.flatMap(({ titles }) => titles).length ?? 0))),
  }
}

/** Whether the text of a question is about exactly this list. While they differ nobody can agree: one of them is an older one. */
export function isListOf(list: Written, text: string): boolean {
  const { parts, more } = textsIn(text)
  const titles = parts.flatMap((part) => part.titles)
  return list.assertions.length === titles.length + more && titles.every((said) => list.assertions.some(({ title }) => names(title, said)))
}

/** The list as far as the question itself names it, for as long as the full one is not here. */
export const listIn = (text: string, digest: string): Written => ({
  digest,
  assertions: textsIn(text).parts.flatMap(({ who, titles }, part) => titles.map((title, i) => ({ id: `p${part}-${i}`, title, behaviour: "", who }))),
})
