// How an agent says that it lacks something, and how several that say the same
// are told apart from the rest. No model is needed for this.

import { bad, good } from "../../engine/src/tools/result"
import { s } from "../../engine/src/tools/schema"
import { oneLine, terms } from "../../engine/src/text"
import { looksSecret } from "../../engine/src/computer/secrets"
import type { ToolDef } from "../../engine/src/contract"
import type { Missing } from "../contract"
import type { KeptWish, Store } from "./store"

/** As in learning (engine/src/memory/learn.ts): three times, in two tasks. */
export const TIMES = 3
export const TASKS = 2
const MOST_IN_SESSION = 5
const KINDS = ["knowledge", "tool", "access", "check"] as const

/** Two notes are about the same when they are of one kind and share at least half of the words of the shorter one, and two at least. */
const EVERY = new Set(["need", "needed", "missing", "miss", "way", "know", "knowledge", "tool", "how", "could", "would", "project", "find", "out", "get", "there", "no", "none", "again", "every", "time", "each", "task"])
export const wordsOf = (text: string): string[] => terms(text, 60).filter(word => !EVERY.has(word)).map(word => word.replace(/(?<=\w{3})(ies|es|s|ing|ed)$/, ""))
export function likeness(a: readonly string[], b: readonly string[]): number {
  const other = new Set(b), both = new Set(a.filter(word => other.has(word))).size, least = Math.min(new Set(a).size, other.size)
  return both < Math.min(2, least) || !least ? 0 : both / least
}
export function sameWish(store: Store, kind: Missing["kind"], what: string): KeptWish | null {
  const words = wordsOf(what), ranked = store.wishes().filter(wish => wish.kind === kind && wish.state !== "taken_out").map(wish => ({ wish, score: Math.max(...[wish.title, ...store.notes(wish.id).map(note => note.what)].map(text => likeness(words, wordsOf(text)))) })).sort((a, b) => b.score - a.score)
  return ranked[0] && ranked[0].score >= 0.5 ? ranked[0].wish : null
}

export function keepNote(store: Store, note: Omit<Missing, "id">): { note: Missing; wish: KeptWish } {
  const clean = { ...note, what: oneLine(note.what, 400), instead: oneLine(note.instead, 400), minutes: Math.max(0, Math.min(600, Math.round(note.minutes))) }
  return store.together(() => {
    const wish = sameWish(store, clean.kind, clean.what) ?? store.newWish(clean.kind, oneLine(clean.what, 100), wordsOf(clean.what)), kept = store.note(clean, wish.id)
    return { note: kept, wish: store.wish(wish.id)! }
  })
}

export function missingTool(store: Store, strangers: (attempt: number) => boolean, now: () => number): ToolDef {
  return {
    name: "missing", effect: "write",
    hint: "Say that you lack something this factory should have: a piece of knowledge, a small program, access to a service, or a check. Say it once and go on working. It is collected, and what is missed often gets made.",
    schema: s.object({
      kind: s.one(KINDS, "knowledge: how something is done here. tool: a small program. access: a service you cannot reach. check: a command that would have found a mistake."),
      what: s.text("One sentence: what you needed. No names of customers, no keys.", 400, 10),
      instead: s.text("One sentence: what you did instead.", 400),
      minutes: s.whole(0, 600, "Roughly how many minutes it cost you."),
    }),
    async run({ grant }, args) {
      const { kind, what, instead, minutes } = args as Pick<Missing, "kind" | "what" | "instead" | "minutes">
      if (looksSecret(`${what} ${instead}`)) return bad("This looks like it holds a key. Say it again without it.")
      if (store.ofSession(grant.attempt) >= MOST_IN_SESSION) return good("Enough was noted in this session. Go on with what you have.")
      const { wish } = keepNote(store, { attempt: grant.attempt, task: grant.task, role: grant.role, kind, what, instead, minutes, afterStrangers: strangers(grant.attempt), at: now() })
      if (wish.state === "in" && wish.part?.startsWith("skills/")) return good(`Noted. There is a skill for something like this: skill:${wish.part.slice("skills/".length)}. Open it if it is offered to you.`)
      return good(wish.state === "refused" ? "Noted. The owner decided earlier not to add this. Go on without it." : "Noted. Go on with what you have.")
    },
  }
}
