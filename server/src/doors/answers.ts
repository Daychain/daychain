// The answer of a person, on its way to the engine. It is written down first and then brought there. When the engine is away it is brought again until it
// has arrived, and after a minute it is said that it is stuck. Both protocols and the Inbox of any program answer through this one place.

import { type Attention, type Seen } from "../../../shell/connect/contract/client-contract"
import type { SignedIn } from "../auth"
import { readAnswer } from "../http/work"
import type { Inside } from "../http/types"
import { no } from "../no"
import { isHuman } from "../people/roles"
import type { Attention as Item, Id } from "../protocol"
import type { Row } from "../store"
import { steady } from "../steady"
import { seenItem, shapes } from "./shapes"
import { yesOf, yesToAnswer } from "./yes"

const STUCK_MS = 60_000
const AGAIN_MS = 5_000

export type Answers = {
  /** Refuses with a sentence, also when it needs a proof that the person is there, or gives the settled item and what the record says. `seen`: undefined for protocol 1, which does not know it. */
  answer(who: SignedIn, id: Id, body: Record<string, unknown>, seen: Seen | null | undefined): Promise<{ item: Item; detail: string }>
  /** Brings what has not arrived yet. Runs by itself. */
  bring(): Promise<void>
  close(): void
}

export function openAnswers(inside: Inside): Answers {
  const { o, store, bus, people, now } = inside, { all, run } = store.sql, shape = shapes(inside), yes = yesOf(o)
  const onTheWay = new Set<Id>(), said = new Map<Id, string>()
  const trouble = (id: Id) => `answer:${id}`

  async function carry(row: Row): Promise<void> {
    const item = store.attentionItem(row.id), reply = JSON.parse(row.reply) as { option: Id | null; text: string; as: string }
    if (!item || !o.work?.answer || onTheWay.has(item.id)) return
    onTheWay.add(item.id)
    try {
      const { ok, note, answered } = await o.work.answer(item, { option: reply.option, text: reply.text }, reply.as).catch((error: Error) => ({ ok: false, note: error.message, answered: "saved" as const }))
      // "saved" and yet all right: this project has no engine that takes answers, so the record is where it ends.
      if (ok) {
        run("UPDATE attention SET answered=?, reply=NULL WHERE id=?", answered, item.id)
        o.troubles?.clear(trouble(item.id))
        said.delete(item.id)
        bus.publish({ type: "attention", workstream: item.workstream, items: [item] })
      } else if (now() - (item.resolved ?? now()) >= STUCK_MS) {
        o.troubles?.put({
          id: trouble(item.id), kind: "answer-stuck", project: item.workstream, what: "An answer was written down and has not reached the engine yet.",
          next: "It is brought again every few seconds until it arrives. Nobody has to answer a second time.", fix: null, fixes: "factory",
        })
        if (said.get(item.id) !== note) o.log?.add("warning", "people", `The answer to ${item.id} is not with the engine yet: ${note}`)
        said.set(item.id, note)
      }
    } finally {
      onTheWay.delete(item.id)
    }
  }
  // It runs behind everything else, so whatever breaks in it is told here and goes no further. One answer that cannot be brought keeps no other back.
  const quietly = steady({ says: "The answers of people could not all be brought to the engines", tell: (level, line) => o.log?.add(level, "people", line) })
  const bring = async (): Promise<void> => void (await quietly(async () => {
    if (!o.work?.answer) return
    let fault: unknown = null
    for (const row of all("SELECT id, reply FROM attention WHERE answered='saved' AND reply IS NOT NULL ORDER BY resolved")) try { await carry(row) } catch (error) { fault ??= error }
    if (fault) throw fault
  }))
  const timer = setInterval(() => void bring(), AGAIN_MS)
  timer.unref?.()

  return {
    bring,
    close: () => clearInterval(timer),
    async answer(who, id, body, seen) {
      const found = store.attentionItem(id)
      // What is no decision of a person was never theirs to answer. The first protocol shows such items as well, and a member closes them.
      const item = found && (seen === undefined || isHuman(found.class)) ? found : no("not-found", "There is no item with that id.")
      const present = (): Attention => shape.attention(store.attentionItem(item.id)!, who)
      if (isHuman(item.class) && !people.mayAnswer(who, item.workstream, item.id, item)) no("role", `This waits for ${people.turnOf(item.workstream, item.id, item).says}.`)
      if (item.resolved !== null) no("settled", "This item is already answered.", { now: present() })
      if (seen === null) no("wrong", `"seen" is missing: which version of the question was answered.`, { at: "seen" })
      if (seen !== undefined && seen !== seenItem(item)) no("changed", "The question changed since you read it. Read it again.", { now: present() })
      const { option, said, answer, detail } = readAnswer(body, item.options)
      await yesToAnswer(o, yes, who, item, { option, text: said })
      const settled = store.transaction(() => {
        const done = store.resolveAttention(item.id, who.user, answer, now()) ?? no("settled", "This item is already answered.", { now: present() })
        run("UPDATE attention SET answered='saved', reply=? WHERE id=?", JSON.stringify({ option: option?.id ?? null, text: said, as: `person:${who.person}` }), item.id)
        return done
      })
      bus.publish({ type: "attention", workstream: settled.workstream, items: [settled] })
      void bring()
      return { item: settled, detail }
    },
  }
}
