// The parts of talking without the rest of the engine: a real record, a real tool server and real short sessions, and somebody at work who does
// only what the test says. For what has to be tried many times.

import type { Crew, Id, ModelPick, Patch, Role } from "../../src/contract"
import { contractDigest, createFlow, createKernel, openStore } from "../../src/core"
import { askGrant } from "../../src/core/grants"
import { nothingOutside } from "../../src/core/holds"
import { type Actor, scriptedProvider } from "../../src/harness/scripted"
import { createBreaker } from "../../src/route/breaker"
import { createSources } from "../../src/route/sources"
import { createHarnesses } from "../../src/run/harnesses"
import type { Sessions } from "../../src/run/sessions"
import { createTalk } from "../../src/run/talk"
import { coreTools } from "../../src/tools/core"
import { createTalking, type Talking } from "../../src/talk"
import { newId } from "../../src/talk/ids"
import type { Delivery } from "../../src/talk/types"
import { createLedger } from "../../src/tools/ledger"
import { createToolServer, type ToolServer } from "../../src/tools/server"
import { assertion, patchOf, profileOf, spec } from "../core/helpers"
import { fastClock } from "../engine/support"
import { client } from "../tools/support"
import { crewWith, EVA, NAMES } from "./support"

export type Desk = { attempt: number; mark: string; system: string; /** Everything that the model gets to read, also what came along. */ call(name: string, args?: Record<string, unknown>): Promise<string>; /** The tools it is offered, with their hints. */ offered(): Promise<Record<string, string>>; leave(): void }

export async function parts(o: { short?: (it: Actor) => Promise<void>; rate?: number; crew?: Crew } = {}) {
  const clock = fastClock(Date.now(), o.rate ?? 60), profile = profileOf(), store = openStore(":memory:", clock.now), flow = createFlow({ store, profile, now: clock.now }), ledger = createLedger()
  const live = new Set<number>(), pick: ModelPick = { harness: "scripted", model: "small", effort: "" }, stopped: { attempt: number; why: string }[] = []
  for (const list of Object.values(profile.roles)) list.splice(0, list.length, pick)
  const shorts: Actor[] = [], harnesses = createHarnesses([{ ...scriptedProvider(async it => { shorts.push(it); it.usage({ fresh: 100, output: 10, cost: 0.0001 }); await (o.short ?? (async () => it.say("From the record.")))(it) }, clock), refuses: () => null }], clock.now)
  await harnesses.look()
  const sessions = { blocked: () => null, heldBy: () => "dollars", at: () => [], running: (attempt: number) => live.has(attempt), pickOf: () => null, send: async () => {}, stop: async (attempt: number, why: string) => { stopped.push({ attempt, why }) } } as unknown as Sessions
  let talking: Talking | null = null, server: ToolServer | null = null
  const kernel = createKernel({ store, profile, flow, now: clock.now, sessions, talk: () => talking })
  const talk = talking = createTalking({ store, flow, profile, crew: o.crew ?? crewWith({ usdPerDay: 100 }), clock, outside: nothingOutside, harnesses, models: createSources({ providers: {}, models: {}, key: () => null, clock }), breaker: createBreaker({ store, now: clock.now }), ledger, sessions, kernel, server: () => server!, sources: () => null, work: () => null })
  server = createToolServer({
    core: [...coreTools({ task: async () => "The task.", talk: createTalk({ store, kernel, sessions, crew: o.crew ?? null, choose: () => null, talking: () => talking }), ledger, clock }).filter(tool => tool.name === "say"), { name: "task_get", hint: "Read your task again.", schema: { type: "object", properties: {}, required: [], additionalProperties: false }, effect: "read", run: async () => ({ ok: true, text: "The task.", more: null }) }, ...talk.tools],
    deferred: [], record: () => {}, over: attempt => ledger.of(attempt).over, beside: talk.beside, clock,
  })
  const goal = store.addGoal({ title: "Greet people", body: "", budgetUsd: 1000, by: EVA, origin: null })
  const contract = { goal, version: 1, assertions: [assertion("VAL-1")] }
  kernel.freeze({ ...contract, digest: contractDigest(contract) }, [{ class: "scope", by: "agent:planner-1", summary: "s", why: "because", task: null }], "agent:planner-1")
  await kernel.run({ kind: "names.set", names: NAMES }, EVA)
  let going = true
  const beat = async (): Promise<void> => { while (going) { talk.look(); await Bun.sleep(Math.max(1, 1000 / (o.rate ?? 60))) } }
  const beating = beat()
  return {
    store, talk, kernel, clock, shorts, goal, stopped,
    task: (title: string): Id => store.addTask(goal, spec({ title })),
    /** Somebody made a change for this task, and somebody else sent it back. */
    refused(task: Id, o: { maker?: string; judge?: string; patch?: Patch; findings?: { what: string; example: string }[] } = {}): { maker: number; judge: number; findings: Id[]; patch: Patch } {
      const route = { pick, p: 0, n: 0, source: "only" as const, why: "test" }, patch = o.patch ?? patchOf(["src/greet.ts"]), past = (seat: string, stage: "code" | "review", role: Role): number => { const busy = store.running().find(attempt => attempt.seat === seat); if (busy) return busy.id; const id = store.addAttempt({ goal, task, stage, role, seat, route }); store.endAttempt(id, "accepted", null, ""); return id }
      const maker = past(o.maker ?? "coder-1", "code", "coder"), judge = past(o.judge ?? "reviewer-1", "review", "reviewer")
      store.setChange(task, "code", maker, patch, "c0")
      return { maker, judge, patch, findings: (o.findings ?? [{ what: "The old reminder still goes out.", example: "Move an appointment. Two mails come instead of one." }]).map(one => store.addFinding(goal, { task, assertion: null, by: judge, severity: "major", where: "src/greet.ts:1", ...one })) }
    },
    /** Somebody sits down to work. */
    sit(seat: string, task: Id | null = null): Desk {
      const role = /^[a-z_]+/.exec(seat)![0] as Role, attempt = store.addAttempt({ goal, task, stage: "code", role, seat, route: { pick, p: 0, n: 0, source: "only", why: "test" } }), grant = askGrant(role, task)
      live.add(attempt)
      ledger.open(attempt)
      const { system } = talk.opens(attempt, grant)!, session = server!.open({ ...grant, attempt, actor: `agent:${seat}`, tools: ["task_get", "say", ...talk.tools.map(tool => tool.name)] }, null), hands = client(session)
      return {
        attempt, system, mark: /with the mark (\S+?)\. Only/.exec(system)?.[1] ?? "none",
        async call(name, args = {}) { const { result } = await hands.rpc("tools/call", { name, arguments: args }); return (result.content as { text: string }[]).map(part => part.text).join("\n\n") },
        offered: async () => Object.fromEntries(((await hands.rpc("tools/list")).result.tools as { name: string; description: string }[]).map(tool => [tool.name, tool.description])),
        leave() { if (!live.delete(attempt)) return; session.close(); ledger.close(attempt); talk.closes(attempt); store.endAttempt(attempt, "accepted", null, "") },
      }
    },
    async say(to: string, words: string | string[], over: Partial<Delivery> = {}): Promise<string> {
      const at = clock.now(), given: Delivery = { turn: newId("t"), to, person: { id: "eva", name: "Eva", is: "person", for: null, role: "owner", programs: false }, room: { id: goal, name: "Greet people", open: true }, goal, task: null, items: [words].flat().map((text, n) => ({ id: newId("m"), at: at + n, words: text })), thread: [], more: 0, wishes: [], until: at + 120_000, ...over }
      const made = await kernel.run({ kind: "turn.deliver", ...given }, EVA)
      if (!made.ok) throw new Error(made.note)
      return given.turn
    },
    async over(turn: string, ms = 8_000) {
      const end = Date.now() + ms
      for (;;) { const row = store.turn(turn)!; if (!["waits", "read", "looking"].includes(row.state)) return row; if (Date.now() > end) throw new Error(`Never over: ${JSON.stringify(row)}`); await Bun.sleep(2) }
    },
    answers: (turn: string): string[] => store.messages(0, 100_000).filter(message => message.turn === turn && message.from.startsWith("agent:")).map(message => message.body),
    async stop() { going = false; await beating; await talk.stop(); await server!.stop(); store.close() },
  }
}
