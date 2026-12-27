// Where the messages touch the rest of the service: an engine as this folder sees it, and what the projects know of their work and of the names in
// their files. service.ts calls this once.

import type { Attempt, Contract, EngineAction, EngineSnapshot, ValidationRun } from "../../../engine/src/contract"
import { results } from "../../../engine/src/core/rules"
import { TALK_RULES } from "../../../engine/src/talk/types"
import type { ResolvedFactory } from "../../../factory/src/contract"
import type { EngineSocket } from "../engines/socket"
import type { RunView } from "../engines/run"
import type { Id } from "../protocol"
import type { Deps, Work } from "./inside"
import type { TalkEngine } from "./types"

const MOST = 1_000
/** The engine has persons and no services at this door. In its log of actions this is the factory itself. */
const SERVICE = "daychain"

export type EnginesHere = {
  /** Null: no engine of ours is behind this project, for example the example. */
  socket(project: Id): EngineSocket | null
  view(project: Id): RunView | null
  /** Another word with another record. */
  epoch(project: Id): string
  /** Whether an engine belongs to it, although none is there yet. */
  awaited(project: Id): boolean
  /** What an owner approved. */
  factory(project: Id): ResolvedFactory | null
}
type Looks = Pick<Deps, "engine" | "work" | "look" | "attempt" | "seats" | "given" | "rules"> & { point(project: Id, id: Id): Promise<{ says: string; proven: boolean } | null>; forget(project: Id): void }

const none = (): Promise<never> => Promise.reject(new Error("The engine is not there yet."))
const NOT_YET: TalkEngine = { can: () => null, held: () => [], epoch: () => "", act: none, turns: none, exchanges: none, messages: none }

export function lookIn(o: EnginesHere): Looks {
  const now = (project: Id): EngineSnapshot | null => { const view = o.view(project); return view?.is === "up" ? view.snapshot : null }
  const workOf = (snapshot: EngineSnapshot | null | undefined): Work | null => (snapshot ? { goals: snapshot.goals, tasks: snapshot.tasks, held: snapshot.held ?? [], working: snapshot.working } : null)
  /** Asked for between two looks of the one who follows the engines, so it can be newer. */
  const asked = new Map<Id, EngineSnapshot>()
  /** Attempts that ran when somebody looked last, so that the whole record is read once. */
  const running = new Map<Id, { epoch: string; after: number; open: Attempt[]; seats: Set<Id> }>(), goalOf = new Map<string, Id>()

  async function attempts(project: Id): Promise<{ open: Attempt[]; seats: Set<Id> } | null> {
    const socket = o.socket(project), epoch = o.epoch(project)
    if (!socket) return null
    let kept = running.get(project)
    if (kept?.epoch !== epoch) running.set(project, kept = { epoch, after: 0, open: [], seats: new Set() })
    for (;;) {
      const rows = await socket.get<Attempt[]>(`/attempts?after=${kept.after}&again=${kept.open.map(({ id }) => id).join(",")}&limit=${MOST}`), fresh = rows.filter(({ id }) => id > kept.after).length
      for (const { seat } of rows) kept.seats.add(seat)
      kept.open = rows.filter(({ outcome }) => outcome === "running")
      kept.after = rows.reduce((most, { id }) => Math.max(most, id), kept.after)
      if (fresh < MOST) return kept
    }
  }

  return {
    engine(project): TalkEngine | null {
      const socket = o.socket(project)
      if (!socket) return o.awaited(project) ? NOT_YET : null
      return {
        can: () => { const snapshot = now(project); return snapshot && (snapshot.can ?? []) },
        held: () => now(project)?.held ?? [],
        epoch: () => o.epoch(project),
        async act(action, as) {
          const { ok, note } = await socket.act(action as EngineAction, as.startsWith("person:") ? as.slice(7) : SERVICE)
          return { ok, says: note }
        },
        turns: after => socket.get(`/turns?after=${after}&limit=${MOST}`), exchanges: after => socket.get(`/exchanges?after=${after}&limit=${MOST}`), messages: after => socket.get(`/messages?after=${after}&limit=${MOST}`),
      }
    },
    // Also when it does not answer at this moment: its goals still have the titles that they had.
    work(project) {
      const seen = o.view(project)?.snapshot, own = asked.get(project)
      if (own && seen && seen.cursor >= own.cursor) asked.delete(project)
      return workOf(own && !(seen && seen.cursor >= own.cursor) ? own : seen)
    },
    async look(project) { const found = await o.socket(project)?.look(); if (found) asked.set(project, found); return workOf(found) },
    attempt: async (project, seat) => (await attempts(project))?.open.findLast(one => one.seat === seat)?.id ?? null,
    seats: async project => [...(await attempts(project))?.seats ?? []],
    given: project => { const factory = o.factory(project); return factory && Object.fromEntries(Object.entries(factory.crew).map(([role, seat]) => [role, factory.workers.find(({ name }) => name === seat?.worker)?.names ?? []])) },
    rules: project => o.factory(project)?.talk ?? TALK_RULES,
    async point(project, id) {
      const socket = o.socket(project), key = `${project}/${o.epoch(project)}/${id}`, known = goalOf.get(key), goals = known ? [known] : (now(project)?.goals ?? []).map(({ id }) => id).reverse()
      if (!socket) return null
      for (const goal of goals) {
        const { contracts, validations } = await socket.get<{ contracts: Contract[]; validations: ValidationRun[] }>(`/goals/${goal}`), contract = contracts.at(-1), run = validations.at(-1)
        const says = contract?.assertions.find(one => one.id === id)?.behaviour
        if (!contract || says === undefined) continue
        goalOf.set(key, goal)
        return { says, proven: run ? results(contract, run).some(({ assertion, result }) => assertion.id === id && result === "pass") : false }
      }
      return null
    },
    forget(project) { running.delete(project); asked.delete(project); for (const key of goalOf.keys()) if (key.startsWith(`${project}/`)) goalOf.delete(key) },
  }
}
