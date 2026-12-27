// Joins the parts of talking and gives the engine what it needs: actions for the kernel, words for a session that begins, what goes along with a
// result of a tool, and a look around every second.

import type { ActionResult, Crew, Grant, Principal, Profile, TalkAction, ToolResult } from "../contract"
import type { CoreKernel, Flow, Store } from "../core"
import { done, refuse } from "../core/flow"
import type { Later } from "../core/hands"
import type { Outside } from "../core/holds"
import { programOf } from "../core/rules"
import type { Clock } from "../tools/clock"
import type { Ledger } from "../tools/ledger"
import type { Beside, FactoryTool, ToolServer } from "../tools/server"
import type { Breaker } from "../route/breaker"
import type { Sources } from "../route/sources"
import type { Harnesses } from "../run/harnesses"
import type { Sessions } from "../run/sessions"
import { newId } from "./ids"
import { newMark, releasedBlock, unmarked } from "./box"
import { createExchanges } from "./exchange"
import { createHolds } from "./hold"
import { createLetters } from "./letter"
import { createLooks, type LookDeps } from "./look"
import { createModels } from "./models"
import { createNames } from "./names"
import { closeLostRuns, createShorts } from "./short"
import { type LookAt, OBJECT, TALK_TOOLS } from "./tools"
import { type Box, createTurns, newBox, TOOLS } from "./turns"
import { type Can, TALK_LIMITS } from "./types"
import { workWords } from "./words"

/** What this engine can do. What is not in here is not sent to it. */
export const CAN: Can[] = ["turn", "hold", "exchange"]

export type Talking = ReturnType<typeof createTalking>
export type TalkingDeps = Pick<LookDeps, "sources" | "work"> & {
  store: Store; flow: Flow; profile: Profile; crew: Crew | null; clock: Clock; outside: Outside; harnesses: Harnesses; models: Sources; breaker: Breaker; ledger: Ledger
  sessions: Sessions; kernel: CoreKernel; server(): ToolServer
}

export function createTalking(o: TalkingDeps) {
  const { store, flow, profile, crew, clock, outside, sessions, ledger } = o
  const boxes = new Map<number, Box>(), names = createNames({ store, crew }), holds = createHolds({ store, clock, names, kernel: () => o.kernel })
  const shorts = createShorts({ store, harnesses: o.harnesses, sources: o.models, breaker: o.breaker, ledger, clock, sessions, server: o.server, gap: () => look() })
  const looks = createLooks({ store, names, sources: o.sources, work: o.work })
  const models = createModels({ store, flow, profile, crew, sessions })
  const turns = createTurns({ store, flow, profile, crew, clock, outside, names, holds, shorts, looks, models, sessions, boxes, others: () => exchanges.size() })
  const exchanges = createExchanges({ store, flow, profile, crew, clock, outside, names, holds, shorts, looks, models, sessions, boxes, people: () => turns.size(), isOver: attempt => turns.isOver(attempt) })
  const letters = createLetters({ store, clock, names, exchanges })

  // What an engine that was killed left open is closed before anybody can begin anything here.
  closeLostRuns(store)
  exchanges.begin()

  /** People go first. */
  const look = (): void => { turns.look(); exchanges.look() }

  /** Whether the session behind this number still goes on. */
  const alive = (attempt: number): boolean => sessions.running(attempt)
  const over = (attempt: number): boolean => { try { return ledger.of(attempt).over } catch { return true } }

  /** Everything between a tool that is done and its model that reads the result. */
  const beside: Beside = (attempt, tool) => {
    if (attempt <= 0) return null
    shorts.rests(attempt)
    return async result => {
      const box = boxes.get(attempt), below: string[] = []
      if (box && TOOLS.includes(tool)) box.calls++
      // Nobody hears anything after the hand-over: there is no next step in which to answer.
      if (!over(attempt)) {
        const said = await holds.wait(attempt, () => alive(attempt) && !over(attempt))
        if (said && box) below.push(releasedBlock(box.mark, { name: names.ofActor(said.by) }, said.words, said.ms))
      }
      await shorts.goesOn(attempt, sessions.pickOf(attempt), () => alive(attempt))
      if (box && alive(attempt) && !over(attempt)) { const people = turns.give(box, tool); below.push(...people, ...exchanges.give(box, TALK_LIMITS.blocksInResult - people.length)) }
      if (box) box.step = clock.now()
      return { result: box ? cleaned(result, box.mark) : result, below: below.join("\n\n") }
    }
  }

  function act(action: TalkAction, actor: Principal, later: Later): ActionResult {
    switch (action.kind) {
      case "turn.deliver": return turns.deliver(action, later)
      case "turn.drop": return typeof action.turn === "string" ? turns.drop(action.turn, action.item ?? null, later) : refuse("Name the turn.")
      case "names.set": {
        const { names: given } = action
        if (typeof given !== "object" || given === null || Array.isArray(given) || !Object.entries(given).every(([seat, name]) => /^[a-z_]{1,40}-\d{1,6}$/.test(seat) && typeof name === "string" && name.trim())) return refuse("The names have to say who sits where, for example \"coder-1\": \"Mara\".")
        names.set(given)
        return done("The names are known.")
      }
      case "work.hold": {
        const held = holds.put(action.attempt, actor, null)
        if (held.ok && said(action.words)) store.addMessage({ from: actor, to: [`agent:${store.attempt(action.attempt)!.seat}`], task: store.attempt(action.attempt)!.task, kind: "notice", body: said(action.words) })
        return held
      }
      case "work.release": return holds.release(action.attempt, actor, said(action.words), later)
      case "message.forget": {
        const origin = String(action.origin), own = /^engine:.*:(\d{1,15})$/.exec(origin)?.[1]
        if (!own) turns.forget(origin, later)
        store.forget(own ? { message: Number(own) } : { origin })
        later.push(async () => store.settleFile())
        return done("Its words are gone from here.", origin)
      }
      case "exchange.stop": return exchanges.stop(action.exchange, actor, later)
      case "exchange.allow": return exchanges.allow(action.exchange, actor)
      default: return refuse("This engine cannot do that yet. What it can do stands in its snapshot, under `can`.")
    }
  }

  return {
    can: CAN, act, beside, names, holds, exchanges, letters,
    /** Whether colleagues write to each other, or only when work is sent back. */
    between: models.rules.between,
    /** What an older service sends to an attempt, as one message of one turn. */
    message(attempt: { id: number; seat: string; goal: string; task: string | null }, text: string, actor: Principal, later: Later): ActionResult {
      const at = clock.now(), outside = programOf(actor), id = actor.replace(/^[a-z]+:/, ""), name = (id: string): string => store.personName(id) ?? id
      return turns.deliver({
        turn: newId("t"), to: attempt.seat, person: { id, name: outside ? outside.program : name(id), is: outside ? "program" : "person", for: outside && name(outside.person), role: "member", programs: false }, room: { id: attempt.goal, name: store.goal(attempt.goal)?.title ?? attempt.goal, open: true }, goal: attempt.goal, task: attempt.task,
        items: [{ id: newId("m"), at, words: text }], thread: [], more: 0, wishes: [], until: at + TALK_LIMITS.turnMs,
      }, later)
    },
    /** The tools of a session that talks, as the tool server offers them. */
    tools: [
      ...TALK_TOOLS.filter(form => turns.tools[form.name]).map((form): FactoryTool => ({ name: form.name, hint: form.hint, schema: form.schema, effect: form.effect, private: true, run: async ({ grant }, args) => {
        // The same tools serve a talk between colleagues, where it has another number.
        if (form.name === "look_up" && exchanges.has(grant.attempt)) return exchanges.lookUp(grant, args.what as LookAt, String(args.words))
        if (form.name === "answer" && String(args.turn).startsWith("x_")) return exchanges.answer(grant, String(args.turn), String(args.text))
        return turns.tools[form.name]!(grant, args)
      } })),
      { name: OBJECT.name, hint: OBJECT.hint, schema: OBJECT.schema, effect: OBJECT.effect, private: true, shownTo: exchanges.judged, run: ({ grant }, args) => exchanges.object(grant, args as { finding: string; text: string }) },
    ] satisfies FactoryTool[],

    /** A session begins. Only one that can answer is written to and hears of a voice: no judge, and nobody who does an old task once more or makes something for the factory. Gives what stands below its instructions. */
    opens(attempt: number, grant: Pick<Grant, "role" | "sayTo" | "tools">): { system: string; beyond(): { turns: number; ms: number } } | null {
      if (grant.sayTo === "none" || !grant.tools.includes("answer")) return { system: "", beyond: () => ({ turns: 0, ms: holds.waited(attempt) }) }
      const seat = store.attempt(attempt)!.seat, mark = newMark(), box = newBox(attempt, seat, mark, clock.now())
      boxes.set(attempt, box)
      return { system: workWords({ name: names.of(seat), role: grant.role, product: profile.name, crew }, mark), beyond: () => ({ turns: box.calls, ms: holds.waited(attempt) + box.waited }) }
    },
    closes(attempt: number): void {
      const box = boxes.delete(attempt)
      holds.forget(attempt)
      if (box) turns.left(attempt)
    },
    /** Short sessions that a provider is busy with. */
    using: shorts.using,

    /** What waits, and what nobody has any more. The first time as soon as models can be used. */
    look(): void { holds.look(); look() },
    async stop(): Promise<void> { await Promise.all([turns.stop(), exchanges.stopAll()]); await letters.settled(); await shorts.stopAll("The engine is being stopped.") },
  }
}

const said = (words: unknown): string => (typeof words === "string" ? words.trim().slice(0, TALK_LIMITS.messageChars) : "")
const cleaned = (result: ToolResult, mark: string): ToolResult => ({ ...result, text: unmarked(result.text, mark), more: result.more === null ? null : unmarked(result.more, mark) })
