// "Stop", "wait" and "go on", without a model. Whoever says them does not wait until a model has understood, and what is held is known here at once, so
// that a "go on" that comes a second behind its "stop" finds it.

import { no } from "../no"
import { allows } from "../people/roles"
import type { Id } from "../protocol"
import type { Inside, Writer } from "./inside"
import { plainOrder } from "./plain"
import { heldSays, QUIN_NAME } from "./says"
import type { Shape } from "./shape"
import { messageOf, turn as turnById, type Turned } from "./store"
import type { Turns } from "./turns"
import { type Hold, QUIN } from "./types"

export type Holds = ReturnType<typeof openHolds>
export function openHolds(inside: Inside, shape: Shape, turns: Turns) {
  const { t, names } = inside
  /** What was held from here a moment ago, before the engine has said so in its picture. */
  const fresh = new Map<string, { attempt: number; at: number }>(), line = new Map<string, Promise<unknown>>(), FRESH_MS = 15_000
  const heldNow = (project: Id, seat: Id): number | null => {
    const mine = fresh.get(`${project}/${seat}`), told = inside.engine(project)?.held().find(hold => hold.seat === seat)?.attempt ?? null
    return mine && inside.now() - mine.at < FRESH_MS ? mine.attempt || null : told
  }
  const can = (project: Id): boolean => inside.engine(project)?.can()?.includes("hold") ?? false
  /** In the order in which they were said. */
  function after<T>(key: string, work: () => Promise<T>): Promise<T> { const next = (line.get(key) ?? Promise.resolve()).then(work, work); line.set(key, next.catch(() => {})); return next }

  async function hold(project: Id, seat: Id, attempt: number, words: string, who: Writer["principal"]): Promise<{ ok: boolean; says: string }> {
    const answer = await inside.engine(project)!.act({ kind: "work.hold", attempt, words }, who)
    if (answer.ok) fresh.set(`${project}/${seat}`, { attempt, at: inside.now() })
    return answer
  }
  async function release(project: Id, seat: Id, attempt: number, words: string, who: Writer["principal"]): Promise<{ ok: boolean; says: string }> {
    const answer = await inside.engine(project)!.act({ kind: "work.release", attempt, words }, who)
    if (answer.ok) fresh.set(`${project}/${seat}`, { attempt: 0, at: inside.now() })
    return answer
  }
  return {
    waits: (project: Id, seat: Id): boolean => heldNow(project, seat) !== null,
    order: (project: Id, text: string, whom: readonly Id[]): "stop" | "go" | null => (whom.length ? plainOrder(text, [...whom.map(seat => (seat === QUIN ? QUIN_NAME : names.nameOf(project, seat)))]) : null),
    /** False: there is nobody at work who could wait, or nothing that waits. Then somebody reads it like any other message. */
    carry: (order: "stop" | "go", id: Id, who: Writer): Promise<boolean> => {
      const turn = turnById(t, id)
      if (!turn) return Promise.resolve(false)
      return after(`${turn.project}/${turn.who}`, async () => {
        if (!can(turn.project)) return false
        // A model held it a moment ago, and the picture here may be older than what the person has read. So for a "go on" the engine is asked again.
        const known = heldNow(turn.project, turn.who) ?? (order === "go" ? (await inside.look(turn.project))?.held.find(one => one.seat === turn.who)?.attempt ?? null : null)
        // Said twice is meant once.
        const attempt = order === "stop" ? known ?? await inside.attempt(turn.project, turn.who) : known
        if (attempt === null) return false
        // Without the words: they stand in the room already, and the engine would keep them there a second time. An order by itself says nothing more.
        const { ok } = order === "go" ? await release(turn.project, turn.who, attempt, "", who.principal) : known !== null ? { ok: true } : await hold(turn.project, turn.who, attempt, "", who.principal)
        if (!ok) return false
        const alone = turnById(t, id)?.messages.length === 1
        const over = t.write(() => {
          if (order === "stop") t.run("UPDATE talk_turn SET asks = ? WHERE id = ?", JSON.stringify([{ kind: "hold", attempt }]), id)
          return alone ? turns.end(id, "left", null) : []
        })
        for (const one of over) turns.told(one)
        return alone
      }).catch((error: Error) => { inside.log(`${order === "stop" ? "Work could not be held" : "Work could not be let go"}: ${error.message}`); return false })
    },
    /** A model held the work, and the last word of the person was to go on. The person counts, also when the model comes with it after the turn was over. */
    after(turn: Turned, asks: Turned["asks"] = turn.asks): (() => void) | null {
      const ask = asks.find(ask => ask.kind === "hold")
      if (!ask) return null
      const row = t.one("SELECT m.* FROM talk_message m JOIN talk_turn_message tm ON tm.message = m.id JOIN talk_turn u ON u.id = tm.turn WHERE u.project = ? AND u.who = ? AND u.person = ? AND m.removed IS NULL ORDER BY m.n DESC LIMIT 1", turn.project, turn.who, turn.person), last = row && messageOf(row)
      if (!last || plainOrder(last.body, [names.nameOf(turn.project, turn.who)]) !== "go") return null
      return () => void after(`${turn.project}/${turn.who}`, () => release(turn.project, turn.who, ask.attempt, "", last.author)).catch((error: Error) => inside.log(`Work could not be let go: ${error.message}`))
    },

    // ── With a button, or by a call ──
    async hold(who: Writer, project: Id, attempt: number, words: string) {
      if (!allows(who.role, "member")) no("role", `This needs the member role in this project. You have the ${who.role} role there.`)
      if (!can(project)) no("engine-silent", "The engine of this project does not answer now, or it cannot hold work yet.")
      const { ok, says } = await inside.engine(project)!.act({ kind: "work.hold", attempt, words }, who.principal)
      if (!ok) no("refused", says)
      const found = inside.engine(project)!.held().find(one => one.attempt === attempt) ?? await inside.look(project).then(work => work?.held.find(one => one.attempt === attempt)), now = inside.now()
      if (found) fresh.set(`${project}/${found.seat}`, { attempt, at: now })
      const hold: Hold = found ?? no("not-now", "Nobody works on that any more.")
      return { attempt, agent: hold.seat, state: hold.state, by: who.name, since: hold.since, until: hold.until, says: heldSays(shape.nameIn(project, hold.seat), hold) }
    },
    async goOn(who: Writer, project: Id, attempt: number, words: string): Promise<{ ok: true; says: string }> {
      if (!allows(who.role, "member")) no("role", `This needs the member role in this project. You have the ${who.role} role there.`)
      if (!can(project)) no("engine-silent", "The engine of this project does not answer now, or it cannot hold work yet.")
      const hold = inside.engine(project)!.held().find(one => one.attempt === attempt) ?? (await inside.look(project))?.held.find(one => one.attempt === attempt) ?? no("not-now", "Nobody waits there any more.")
      // An outside agent lets go only what it held itself. The hold of a person is that person's word.
      if (who.program && hold.by !== who.principal) no("person-only", `${shape.personName(hold.by.replace(/^person:/, ""))} said that it waits, so a person says when it goes on.`)
      const { ok, says } = await release(project, hold.seat, attempt, words, who.principal)
      if (!ok) no("refused", says)
      return { ok: true, says: `${shape.nameIn(project, hold.seat)} goes on.` }
    },
  }
}
