// A whole engine whose colleagues can be written to. The sessions at work play their part as in ../engine/support.ts; a short session, which is
// no attempt, plays one of its own.

import type { Crew } from "../../src/contract"
import type { EngineOptions } from "../../src/engine"
import { type Actor, scriptedProvider } from "../../src/harness/scripted"
import { type Delivery, TALK_RULES, type TalkRules, type TalkTurn } from "../../src/talk/types"
import { newId } from "../../src/talk/ids"
import { crewOf } from "../context/helpers"
import { type Cast, fastClock, play, type Seat, world, type World } from "../engine/support"

export const EVA = "person:eva"
/** How each colleague sounds in these tests. Nobody who judges may ever be told one of them. */
export const VOICE = "You talk like a person from the harbour."
export const NAMES = { "tester-1": "Zelda", "coder-1": "Mara", "coder-2": "Timo", "senior-1": "Greta", "reviewer-1": "Hal", "reviewer-2": "Iris", "signer-1": "Nils", "planner-1": "Nora", "rescuer-1": "Rosa", "user_tester-1": "Lin" }

export const crewWith = (talk: Partial<TalkRules> = {}): Crew => ({ ...crewOf(), voices: Object.fromEntries(["planner", "tester", "coder", "senior", "reviewer", "signer", "user_tester", "rescuer", "explorer", "orchestrator"].map(role => [role, { others: { is: VOICE, sounds: ["Aye, that was me."], more: null } }])), talk: { ...TALK_RULES, ...talk } })

export type Short = Actor & { nth: number }
export type TalkWorld = World & {
  shorts: Short[]
  /** Writes to somebody. Gives the turn. */
  say(to: string, words: string | string[], over?: Partial<Delivery>): Promise<string>
  more(turn: string, words: string): Promise<{ ok: boolean; note: string }>
  turn(id: string): TalkTurn
  /** Waits until nothing more happens with it. */
  over(id: string, ms?: number): Promise<TalkTurn>
  words(id: string): string | null
  /** What anybody answered in this turn. */
  answers(id: string): string[]
}

type World_ = NonNullable<Parameters<typeof world>[0]>
const sent = new Map<string, Delivery>()

export async function talkWorld(o: { short?: (it: Short) => Promise<void>; cast?: Partial<Cast>; crew?: Crew; profile?: string; options?: Partial<EngineOptions>; onExec?: World_["onExec"]; before?: World_["before"]; rate?: number } = {}): Promise<TalkWorld> {
  const clock = fastClock(Date.now(), o.rate ?? 20), seats: Seat[] = [], shorts: Short[] = []
  const part = o.short ?? (async it => it.say("It is on its way."))
  const work = play(o.cast ?? {}, () => w.engine, seats)
  const harness = scriptedProvider(async actor => {
    if (actor.spec.attempt > 0) return work(actor)
    const it: Short = Object.assign(actor, { nth: shorts.length + 1 })
    shorts.push(it)
    actor.usage({ fresh: 500, output: 40, cost: 0.002 })
    await part(it)
  }, clock)
  // The same object, because whoever prepares the folder may still change it.
  const given = o.options ?? {}, options: Partial<EngineOptions> = Object.assign(given, { clock, crew: o.crew ?? crewWith(), harnesses: [{ ...harness, refuses: () => null }], ...given })
  const w = await world({ options, ...(o.profile ? { profile: o.profile } : {}), ...(o.onExec ? { onExec: o.onExec } : {}), ...(o.before ? { before: o.before } : {}) })
  await w.engine.run({ kind: "names.set", names: NAMES }, EVA)
  const it: TalkWorld = Object.assign(w, {
    shorts, seats,
    async say(to: string, words: string | string[], over: Partial<Delivery> = {}) {
      const at = clock.now(), task = over.task === undefined ? null : over.task, goal = over.goal === undefined ? (w.engine.read.goals()[0]?.id ?? null) : over.goal
      const given: Delivery = {
        turn: newId("t"), to, person: { id: "eva", name: "Eva", is: "person", for: null, role: "owner", programs: false }, room: { id: goal ?? "team", name: "Greet people", open: true }, thread: [], more: 0, wishes: [], until: at + 120_000, ...over, goal, task,
        items: [words].flat().map((text, n) => ({ id: newId("m"), at: at + n, words: text })),
      }
      sent.set(given.turn, given)
      const made = await w.engine.run({ kind: "turn.deliver", ...given }, EVA)
      if (!made.ok) throw new Error(made.note)
      return given.turn
    },
    async more(turn: string, words: string) {
      const before = sent.get(turn)!, at = clock.now(), given = { ...before, items: [...before.items, { id: newId("m"), at, words }], until: at + 120_000 }
      sent.set(turn, given)
      return w.engine.run({ kind: "turn.deliver", ...given }, EVA)
    },
    turn: (id: string) => w.engine.read.turns(0).find(turn => turn.id === id)!,
    async over(id: string, ms = 10_000) {
      await w.until(`the turn is over: ${JSON.stringify(w.engine.read.turn(id))}`, () => !["waits", "read", "looking"].includes(it.turn(id).state), ms)
      return it.turn(id)
    },
    words: (id: string) => { const { answer } = it.turn(id); return answer && w.engine.read.message(answer.message)!.body },
    answers: (id: string) => w.engine.read.messages(0, 1000).filter(message => message.turn === id && message.from.startsWith("agent:")).map(message => message.body),
  })
  return it
}
export const deliveryOf = (turn: string): Delivery => sent.get(turn)!

/** The mark that a session was told. */
export const markOf = (actor: Actor): string => /with the mark (\S+?)\. Only/.exec(actor.spec.system)?.[1] ?? "no mark"
/** The turn a block in this text is about. */
export const turnIn = (text: string): string | null => /with answer, turn (t_\w+), then/.exec(text)?.[1] ?? null
/** Makes calls at work until a block comes along, and gives its text. */
export async function untilAsked(seat: Actor, calls = 400): Promise<string> {
  for (let n = 0; n < calls; n++) { const { text } = await seat.call("task_get"); if (turnIn(text)) return text; await Bun.sleep(10) }
  throw new Error("Nobody asked anything.")
}
