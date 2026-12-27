// Two lists to find skills and plugins in. Both are searched on this machine, so
// nobody learns what somebody looks for. The first comes with the program: skills
// in public collections, each at the commit at which we looked at it. The second is
// the public list for DeepSeek Harness. It is off until somebody turns it on, and
// everything in it is the word of a stranger.

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { oneLine } from "../../engine/src/text"
import type { Listed, PublicList } from "../contract"
import { visible } from "../src/connect/pin"
import { atMost, plainSend, type Send } from "../src/connect/send"
import known from "./collections.json"
import { isMap } from "./text"

type Collection = { title: string; by: string; address: string; path: string; ref: string; licence: string; skills: string[] }
const shelf = known as { looked: string; collections: Collection[] }

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
/** How well words fit. A name counts most. Zero when one of the words is nowhere. */
function fit(wanted: string[], name: string, says: string): number {
  const names = wordsOf(name), text = wordsOf(says)
  const scores = wanted.map(word => (names.includes(word) ? 20 : names.some(item => item.startsWith(word)) ? 8 : text.includes(word) ? 3 : text.some(item => item.startsWith(word)) ? 1 : 0))
  return scores.includes(0) ? 0 : scores.reduce<number>((sum, item) => sum + item, 0)
}
function best<T>(all: T[], words: string, limit: number, of: (item: T) => [name: string, says: string]): T[] {
  const wanted = wordsOf(words)
  if (!wanted.length) return all.slice(0, limit)
  return all.map(item => ({ item, score: fit(wanted, ...of(item)) })).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map(({ item }) => item)
}

export const collections: PublicList = {
  id: "collections", title: "Public collections of skills", holds: "skills", local: true,
  says: `Skills that other people publish. Daychain looked at the form and the licence of each on ${shelf.looked}, and not at whether it helps.`,
  async search(words, limit) {
    const all = shelf.collections.flatMap(from => from.skills.map(name => ({ name, from })))
    return best(all, words, limit, ({ name, from }) => [name, `${from.title} ${from.by}`]).map(({ name, from }): Listed => ({
      list: "collections", name, title: name, says: `In "${from.title}" by ${from.by}.`, source: `https://${from.address.replace(":", "/")}/tree/${from.ref}${from.path ? `/${from.path}` : ""}`,
      known: [`from ${from.by}`, `licence ${from.licence}`, `at the commit of ${shelf.looked}`], others: all.filter(item => item.name === name).length - 1,
    }))
  },
}

const LIST = "https://api.dsh-plugin.org/plugins.en.json", A_DAY = 24 * 60 * 60_000
type Row = { s: string; o: string; n: string; d: string; f: string[]; t: string[]; u: string; r: { npmPackage: string } }
const isRow = (item: unknown): item is Row => isMap(item) && ["s", "o", "n", "d"].every(key => typeof item[key] === "string") && /^[\w.-]+$/.test(String(item["s"])) && /^[\w.-]+$/.test(String(item["o"]))
/** What such a plugin says when it brings something that is not its own program. */
const USABLE = /\bskills?\b|\bmcp\b|\bprompts?\b/i

/** `folder` keeps the list for a day. */
export function deepseek(folder: string, send: Send = plainSend([new URL(LIST).hostname]), now: () => number = Date.now): PublicList {
  const file = join(folder, "dsh-plugins.json")
  let rows: { at: number; all: Row[] } | null = null
  async function load(): Promise<Row[]> {
    if (rows && now() - rows.at < A_DAY) return rows.all
    const kept = existsSync(file) ? statSync(file).mtimeMs : 0
    let all: Row[] | null = null
    if (now() - kept >= A_DAY) {
      try {
        const answer = await send(new Request(LIST, { signal: AbortSignal.timeout(60_000), headers: { accept: "application/json", "user-agent": "daychain" } }))
        if (answer.status === 200) { const value: unknown = await atMost(answer, 32 * 1024 * 1024, () => new Error("too long")).json(); if (Array.isArray(value)) all = value.filter(isRow) }
      } catch { /* The list of yesterday is better than none. */ }
      if (all) { mkdirSync(folder, { recursive: true }); writeFileSync(`${file}.new`, JSON.stringify(all)); renameSync(`${file}.new`, file) }
    }
    if (!all) { if (!kept) throw new Error("The list of plugins for DeepSeek Harness did not answer. Try again later."); all = (JSON.parse(readFileSync(file, "utf8")) as unknown[]).filter(isRow) }
    rows = { at: now(), all }
    return all
  }
  return {
    id: "deepseek-harness", title: "Plugins for DeepSeek Harness", holds: "both", local: true,
    says: "Anybody can be in this list, and it calls every entry verified. Daychain can use skills and server addresses out of these plugins, and never their programs. Most of them are only a program.",
    async search(words, limit) {
      const all = await load(), usable = (row: Row): boolean => USABLE.test(`${row.n} ${row.d} ${(row.f ?? []).join(" ")}`), twins = new Map<string, number>()
      for (const { n } of all) twins.set(n.toLowerCase(), (twins.get(n.toLowerCase()) ?? 0) + 1)
      // Those that could have something come first.
      const hits = best(all, words, 500, row => [`${row.n} ${row.s}`, `${row.d} ${(row.f ?? []).join(" ")} ${(row.t ?? []).join(" ")}`])
      return [...hits.filter(usable), ...hits.filter(row => !usable(row))].slice(0, limit).map((row): Listed => ({
        list: "deepseek-harness", name: `${row.o}/${row.s}`, title: oneLine(visible(row.n), 100), says: oneLine(visible(row.d), 300), source: `github.com:${row.o}/${row.s}`,
        known: ["nobody at Daychain has looked at it", `published by the GitHub account ${row.o}`, usable(row) ? "it speaks of skills, prompts or a server, which may be usable" : "it speaks only of a program, so there is probably nothing to take over"],
        others: twins.get(row.n.toLowerCase())! - 1,
      }))
    },
  }
}
