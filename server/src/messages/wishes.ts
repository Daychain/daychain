// What somebody wanted, from the words to what became of it. A colleague hands a wish on with a tool, and then it is a record here and no longer her
// business: Quin gets the person's own words, and the line under her answer follows it to its end. One message makes one wish, however many hand it on.

import { no } from "../no"
import type { Id } from "../protocol"
import type { TalkChats } from "./chats"
import { type Inside, tell, type Writer } from "./inside"
import type { Promises } from "./promises"
import { oneLine } from "./says"
import { keyOf } from "./shape"
import { type Kept, message, newId, turnOf, type Turned, type Wished, wishOf } from "./store"
import type { Turns } from "./turns"
import { type Asks, QUIN } from "./types"

/** How often Quin is asked again about a wish when no model answered him, and how long after. */
const TRIES = 3, LATER_MS = 5 * 60_000

export type Wishes = ReturnType<typeof openWishes>
export function openWishes(inside: Inside, o: { turns: Turns; chats: TalkChats; promises(): Promises; /** Ends his answer without a word. */ drop(turn: Id): void; /** Asks once more for what was asked for already. */ finish(wish: Id): Promise<void> }) {
  const { t } = inside, { turns } = o
  const get = (id: Id): Wished | null => { const row = t.one("SELECT * FROM talk_wish WHERE id = ?", id); return row && wishOf(row) }
  const under = (message: Id): Wished | null => { const row = t.one("SELECT * FROM talk_wish WHERE message = ?", message); return row && wishOf(row) }
  /** Everybody who reads the room hears that its line is another one. */
  function told(id: Id): void { const wish = get(id), at = wish && message(t, wish.message); if (wish && at) tell(inside, "wish.changed", at, id, WORDS[wish.state]) }
  const turnsOf = (wish: Id): Turned[] => t.all("SELECT * FROM talk_turn WHERE because = ? ORDER BY at, rowid", wish).map(row => turnOf(t, row))

  /** In a write. Null: there is one of this message already, and Quin has it. */
  function make(row: Kept, turn: Pick<Turned, "person" | "who">, line: string): Id | null {
    const before = under(row.id), at = inside.now()
    if (before) {
      if (before.state !== "back" && before.state !== "declined") return null
      t.run("UPDATE talk_wish SET state = 'with-quin', because = NULL, became = NULL, doing = NULL, at = ? WHERE id = ?", at, before.id)
      return before.id
    }
    const id = newId("w", at)
    t.run("INSERT INTO talk_wish(id, message, project, person, via, line, state, at) VALUES(?,?,?,?,?,?,'with-quin',?)", id, row.id, row.project, turn.person, turn.who === QUIN ? null : turn.who, oneLine(line), at)
    return id
  }
  /** In a write. Quin's part of it: the person's own words, in the place where they stand. */
  const hand = (wish: Id, turn: Pick<Turned, "project" | "room" | "thread" | "person" | "messages">): Id => turns.ask({ project: turn.project, room: turn.room, thread: turn.thread, person: turn.person, who: QUIN, messages: turn.messages, at: inside.now(), because: wish })
  const set = (id: Id, state: Wished["state"], more: { became?: Id | null; because?: string | null } = {}): boolean => t.run("UPDATE talk_wish SET state = ?, became = ifnull(?, became), because = ? WHERE id = ? AND state IN ('with-quin', 'work')", state, more.became ?? null, more.because ?? null, id) > 0

  /** In a write. Nothing was begun for it yet, so it can end. */
  function back(wish: Wished): (() => void) | null {
    if (wish.state !== "with-quin" || wish.doing !== null || !set(wish.id, "back")) return null
    const open = turnsOf(wish.id), over = open.flatMap(turn => turns.end(turn.id, "left", null))
    return () => {
      for (const turn of over) o.drop(turn)
      // A card that waits for a yes would begin it all the same.
      for (const { id } of open.flatMap(turn => t.all<{ id: Id }>("SELECT c.id FROM talk_card c JOIN talk_message m ON m.id = c.message WHERE m.answers = ? AND c.state = 'open'", turn.id))) o.chats.chats.setProposal(id, "dismissed", "It was taken back.")
      told(wish.id)
    }
  }

  return {
    get, under, told, back,
    /** In the write of an answer: what the colleague handed on, and what she was told to take back. */
    carry(turn: Turned): (() => void)[] {
      const after: (() => void)[] = [], last = message(t, turn.messages.at(-1) ?? ""), lines = turn.asks.flatMap(ask => (ask.kind === "pass_on" ? [ask.line] : []))
      if (last && last.removed === null && lines.length) {
        const wish = make(last, turn, lines.join("; "))
        if (wish) { const next = hand(wish, turn); after.push(() => { told(wish); turns.give(next) }) }
      }
      for (const ask of turn.asks) if (ask.kind === "take_back") {
        const wish = get(ask.wish), end = wish && wish.person === turn.person && wish.project === turn.project ? back(wish) : null
        if (end) after.push(end)
      }
      return after
    },
    /** In a write. Somebody presses *Give this to Quin* because the colleague forgot. */
    give(turn: Turned, words: string): Id {
      const last = message(t, turn.messages.at(-1)!)!, wish = make(last, turn, words)
      return wish ?? no("not-now", under(last.id)?.state === "with-quin" ? "Quin has it already." : "It became a goal already, or it is in the work.")
    },
    /** In a write. Somebody asked Quin himself. It is followed in the same way. Null: this message has one already. */
    own: (row: Kept, person: Id, line: string): Id | null => make(row, { person, who: QUIN }, line),
    /** Which wishes Quin answers here: those that he was given for, those of its messages, or the one that he asked something about before. */
    of(turn: Turned): Wished[] {
      const open = t.all("SELECT * FROM talk_wish WHERE project = ? AND person = ? AND state = 'with-quin' ORDER BY at", turn.project, turn.person).map(wishOf), own = open.filter(({ id, message }) => id === turn.because || turn.messages.includes(message))
      if (own.length) return own
      const near = open.filter(wish => { const at = message(t, wish.message); return at?.room === turn.room && at.thread === turn.thread && turnsOf(wish.id).some(({ state }) => state === "answered" || state === "left") })
      return near.length === 1 ? near : []
    },

    // ── What Quin does with it ──
    /** Written before it is asked for. False: something is asked for it already. */
    begins: (id: Id, input: unknown): boolean => t.run("UPDATE talk_wish SET doing = ? WHERE id = ? AND state = 'with-quin' AND doing IS NULL", JSON.stringify(input), id) > 0,
    /** It was refused after all, so it can be tried in another way. */
    not: (id: Id): void => void t.run("UPDATE talk_wish SET doing = NULL WHERE id = ? AND became IS NULL", id),
    became(id: Id, state: "goal" | "work", what: Id | null): void { if (set(id, state, { became: what })) told(id) },
    declined(id: Id, because: string): void { if (t.write(() => (get(id)?.doing === null ? set(id, "declined", { because: oneLine(because, 200) }) : false))) told(id) },

    // ── Taking back ──
    /** The wish or the promise under a message, under the answer to it, or by its own id. */
    withdraw(_who: Writer, asks: Asks, project: Id, row: Kept | null, id: Id): Id {
      const me = keyOf(asks), turn = row?.answers ? t.one("SELECT * FROM talk_turn WHERE id = ?", row.answers) : null, from = turn ? turnOf(t, turn).messages : row ? [row.id] : []
      const wish = id.startsWith("w_") ? get(id) : from.map(under).find(found => found !== null) ?? null, promise = o.promises().under(id.startsWith("pr_") ? { id } : { messages: from })
      const mine = [wish, promise].filter(one => one !== null && one.project === project)
      if (!mine.length) no(row ? "not-now" : "not-found", row ? "Nothing came of it that could be taken back." : "There is no such wish here.", { at: "message" })
      if (mine.some(one => one!.person !== me)) no("role", "Only whoever wished for it can take it back.", { at: "message" })
      const end = wish && t.write(() => back(wish)), over = promise && promise.ended === null && o.promises().takeBack(promise.id)
      end?.()
      if (!end && !over) no("not-now", wish?.doing && wish.state === "with-quin" ? "Quin is beginning it right now. Look again in a moment." : wish?.state === "goal" || wish?.state === "work" ? "It became a goal already, or it is in the work. goals.cancel or tasks.cancel ends that." : "It is over already.")
      return wish?.message ?? promise!.message
    },
    /** For somebody who deletes the message: what had come of it. */
    undone: (message: Id): string | null => { const wish = under(message); return wish?.state === "goal" ? `It had become a goal${wish.became ? `, ${wish.became}` : ""}. That goes on.` : wish?.state === "work" ? "It was in the work already. That goes on." : wish?.state === "with-quin" ? "Quin was asked to take it up, and does not any more." : null },
    /** In a write. The words of it go with the message. */
    forget(message: Id): (() => void) | null { const wish = under(message), end = wish && back(wish); if (wish) t.run("UPDATE talk_wish SET line = 'something that was deleted', because = NULL, doing = CASE WHEN doing IS NULL THEN NULL ELSE '{}' END WHERE id = ?", wish.id); return end },

    /** Those that nobody has: the model did not answer him, or the service was stopped at the wrong moment. */
    tick(): void {
      for (const wish of t.all("SELECT * FROM talk_wish WHERE state = 'with-quin'").map(wishOf)) {
        if (wish.doing !== null) {
          const isAtIt = t.one(`SELECT 1 FROM talk_turn t JOIN talk_turn_message tm ON tm.turn = t.id WHERE tm.message = ? AND t.who = '${QUIN}' AND t.state IN ('waits', 'read', 'looking')`, wish.message) !== null
          if (!isAtIt) void o.finish(wish.id).catch((error: Error) => inside.log(`A goal could not be begun: ${error.message}`))
          continue
        }
        // What somebody asked Quin himself, he has answered. Only what a colleague handed on can be lying there.
        if (wish.via === null) continue
        const mine = turnsOf(wish.id), last = mine.at(-1), at = message(t, wish.message)
        if (!at || at.removed !== null || (last && last.state !== "failed") || mine.length >= TRIES || (last && inside.now() - last.since < LATER_MS * mine.length)) continue
        const from = t.one("SELECT t.* FROM talk_turn t JOIN talk_turn_message tm ON tm.turn = t.id WHERE tm.message = ? AND t.person = ? ORDER BY t.at LIMIT 1", wish.message, wish.person)
        turns.give(t.write(() => hand(wish.id, { project: wish.project, room: at.room, thread: at.thread, person: wish.person, messages: from ? turnOf(t, from).messages : [at.id] })))
      }
    },
  }
}
const WORDS: Record<Wished["state"], string> = { "with-quin": "Quin has a wish.", goal: "A wish became a goal.", work: "A wish is in the work.", back: "A wish was taken back.", declined: "A wish is not done." }
