// Sending work back in two parts. Whoever judged has settled the findings in a session without a voice. After that a short session in the same
// name writes a few sentences to whoever made it. It gets the findings and nothing else, and they stand below its words exactly as they were
// judged: whatever it leaves out or adds, nothing in them changes. When there is no letter the findings go alone, as they are on record already.

import type { Id } from "../contract"
import type { Store } from "../core"
import { oneLine } from "../text"
import type { Clock } from "../tools/clock"
import { linesOf } from "./box"
import { newId } from "./ids"
import { lineOf, plainLine } from "./line"
import { actorOf, type Exchanges } from "./exchange"
import type { Names } from "./names"
import { plainAnswer } from "./turns"
import { TALK_LIMITS as LIMITS } from "./types"
import { colleagueBrief, colleagueWords } from "./words"

/** Work waits this long for the letter that belongs to it. */
const WAIT_MS = 30_000, LETTER_MS = 45_000, LOOK_MS = 200

/** `refused`: a change was sent back. `tried`: the product was used and something was wrong. `rescued`: somebody found out why it kept going wrong. */
export type LetterKind = "refused" | "tried" | "rescued"
export type Letter = { kind: LetterKind; /** The seat that settled it, and the one that has to act. */ from: Id; to: Id; goal: Id; task: Id | null; /** Word for word what was settled. */ findings: string }

const ASKS: Record<LetterKind, (name: string) => string> = {
  refused: name => `You judged ${name}'s change and sent it back. Write ${name} two or three sentences to go with the findings: what matters most, and what you would do first.`,
  tried: name => `You used the product as a customer does, and something in it did not hold. Write ${name} two or three sentences to go with what you saw: what a customer runs into, and what is the worst of it.`,
  rescued: name => `You found out why this task kept going wrong. Write ${name} two or three sentences to go with it: what was behind it, and what is different now.`,
}

export type Letters = ReturnType<typeof createLetters>

export function createLetters({ store, clock, names, exchanges }: { store: Store; clock: Clock; names: Names; exchanges: Exchanges }) {
  /** Letters that are being written, by the task or goal they are about. */
  const open = new Map<Id, Promise<void>>()

  async function write({ kind, from, to, goal, task, findings }: Letter): Promise<void> {
    if (exchanges.stopped(goal, task, [from, to])) return
    const id = newId("x"), name = names.of(to), title = (task ? store.task(task)?.spec.title : null) ?? store.goal(goal)?.title ?? goal, version = kind === "refused" ? exchanges.versionOf(task) : null
    await exchanges.busy(id, async own => {
      const said = await exchanges.speak({
        ref: id, kind: "letter", cause: null, seat: from, judge: false, line: true, own, ms: LETTER_MS, about: { goal, task }, grant: { ...exchanges.grantFor(from, task), tools: [] }, system: colleagueWords(exchanges.self(from)),
        brief: colleagueBrief({
          now: exchanges.stamp(), self: exchanges.self(from), to: exchanges.listener(to), working: false, team: [], record: null, wish: exchanges.wishOf(goal), talk: [], last: null, judge: false,
          fixed: [`What stands under "What was settled" goes to ${name} below your words, exactly as it is. You cannot change it, add to it or leave something out. So do not repeat it as a list, and claim nothing that is not in it.`],
          matter: [{ title: "What was settled", text: findings }], ask: `${ASKS[kind](name)} "answer" is false.`,
        }),
      })
      const words = said ? linesOf(said.text).join("\n").trim() : ""
      if (own.cut || plainAnswer(words) === "") return
      store.write(() => {
        // Stopped, or somebody did something else with the task in the meantime.
        if (exchanges.stopped(goal, task, [from, to])) return
        const about = lineOf(said!.about) || plainLine(title, "sent back")
        store.openExchange({ id, goal, task, between: [from, to], about, cause: null, version })
        store.addMessage({ from: actorOf(from), to: [actorOf(to)], task, kind: "finding", body: `${words.slice(0, LIMITS.betweenChars)}\n\n${findings}`, exchange: id, about })
        store.saidThere(id, null, version)
        store.endExchange(id, "settled")
      })
    })
  }

  return {
    /** Begins to write. Nothing waits for it but the work it belongs to. */
    send(letter: Letter): void {
      const about = letter.task ?? letter.goal, before = open.get(about) ?? Promise.resolve(), work: Promise<void> = before.then(() => write(letter)).catch(error => { store.event("engine", "engine", `A letter failed inside the engine: ${oneLine(String((error as Error).message), 200)}`) }).finally(() => { if (open.get(about) === work) open.delete(about) })
      open.set(about, work)
    },
    /** Comes back when the letter about this is there, or when that takes too long. */
    async ready(about: Id): Promise<void> {
      for (const end = clock.now() + WAIT_MS; open.has(about) && clock.now() < end;) await new Promise<void>(resolve => clock.after(LOOK_MS, resolve))
    },
    async settled(): Promise<void> { await Promise.allSettled([...open.values()]) },
  }
}
