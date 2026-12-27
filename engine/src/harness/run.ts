// Runs one session from start to end: opens the tools for it, watches its
// limits, and always comes back with a Handoff, also when the agent left none.

import type { Computer, Grant, Handoff, HarnessProvider, Held, ModelPick, SessionEvent } from "../contract.ts"
import { sameModel } from "../judges.ts"
import type { Clock } from "../tools/clock.ts"
import type { Ledger, SessionLog } from "../tools/ledger.ts"
import type { FactoryTool, ToolServer, ToolSession } from "../tools/server.ts"

/** Time a harness gets to end a session after it was told to stop. */
const stopMs = 10_000
const keptText = 2_000

export type RunOptions = {
  /** Tools of this session alone, such as those of connectors. */
  extra?: FactoryTool[]
  provider: HarnessProvider
  server: ToolServer
  ledger: Ledger
  clock: Clock
  grant: Grant
  computer: Computer | null
  pick: ModelPick
  system: string
  brief: string
  limits: { minutes: number; turns: number; usd: number }
  /** Time to end by itself after the handover. Without more than a moment, a program that says only at the end what it used never does. */
  partingMs?: number
  /** Turns and time that were not the task's: answering somebody, or waiting because a person asked for it. They do not count against its limits. */
  beyond?(): { turns: number; ms: number }
  onEvent?(event: SessionEvent): void
}

export type RunEnd =
  | "done"
  | "blocked"
  /** It ended by itself, or used up its tries, without an accepted `finish`. */
  | "no_finish"
  | "limit"
  | "stopped"
  /** Reasons outside the task: the program broke, or the model could not be used. */
  | "crashed"
  | "unavailable"

export type RunResult = {
  end: RunEnd
  /** One plain sentence. For "blocked" it is the agent's own reason. */
  detail: string
  /** What an agent that is blocked holds responsible. */
  blockedOn: "task" | "tests" | null
  /** What it says the product does already. */
  holds?: Held[]
  handoff: Handoff
  /** The model that answered, when its provider said so. One that was not asked for is kept, also when others answered as well. */
  model?: string
  cost: number
  tokens: { fresh: number; cached: number; output: number }
  turns: number
  ms: number
}

export type Run = {
  done: Promise<RunResult>
  /** Delivered at the agent's next turn. Rejects when this harness cannot take messages. */
  send(text: string): Promise<void>
  stop(why: string): Promise<void>
}

export function runSession(o: RunOptions): Run {
  const { attempt } = o.grant
  const started = o.clock.now()
  const log = o.ledger.open(attempt)
  const { tools, session } = open()
  const tokens = { fresh: 0, cached: 0, output: 0 }
  let cost = 0
  let turns = 0
  let said = ""
  let model: string | undefined
  /** Whether anything came with the last reply. A provider in trouble may answer with success and nothing in it. */
  let empty = true, wrote = false, did = false, counts = false
  let halted: { end: RunEnd; detail: string } | null = null
  const giveUp = Promise.withResolvers<null>()
  const timers: (() => void)[] = []

  function open() {
    let tools: ToolSession | null = null
    try {
      tools = o.server.open(o.grant, o.computer, o.extra)
      const { url, token } = tools
      return { tools, session: o.provider.start({ attempt, pick: o.pick, system: o.system, brief: o.brief, tools: { url, token }, limits: o.limits }) }
    } catch (error) {
      tools?.close()
      o.ledger.close(attempt)
      throw error
    }
  }

  async function halt(end: RunEnd, detail: string): Promise<void> {
    halted ??= { end, detail }
    // From here on the session can change nothing, whatever its process still does.
    if (halted.end !== "done") tools.close()
    timers.push(o.clock.after(stopMs, () => giveUp.resolve(null)))
    await Promise.race([session.stop(detail).catch(() => {}), giveUp.promise])
  }

  function take(event: SessionEvent): void {
    if (event.type === "model" && (model === undefined || sameModel(model, o.pick.model))) model = event.name.slice(0, 200)
    if (event.type === "text") said = (said + event.delta).slice(-keptText)
    if (event.type === "text" && event.delta.trim()) [empty, wrote] = [false, true]
    if (event.type === "tool") [empty, did] = [false, true]
    if (event.type !== "usage") return
    if (event.cost === 0 || event.fresh + event.cached + event.output > 0) {
      counts ||= event.output > 0
      // Where replies are counted, one with a step in it has tokens. The step before a reply without any belongs to the reply before.
      empty = event.output === 0 && !wrote && (counts || !did)
      wrote = did = false
    }
    tokens.fresh += event.fresh
    tokens.cached += event.cached
    tokens.output += event.output
    cost += event.cost
    // An event with only a cost corrects earlier ones; every other one is a reply of the model.
    if (event.cost === 0 || event.fresh + event.cached + event.output > 0) turns++
    if (halted !== null) return
    if (cost > o.limits.usd) void halt("limit", `It spent more than the $${o.limits.usd} it was allowed.`)
    else if (turns > o.limits.turns + (o.beyond?.().turns ?? 0)) void halt("limit", `It used more than the ${o.limits.turns} turns it was allowed.`)
  }

  async function follow(): Promise<Extract<SessionEvent, { type: "ended" }>> {
    for await (const event of session.events) {
      o.onEvent?.(event)
      if (event.type === "ended") return event
      take(event)
    }
    return { type: "ended", why: "crash", detail: "The harness stopped without saying why." }
  }

  async function run(): Promise<RunResult> {
    const most = o.limits.minutes * 60_000, late = (): void => {
      const left = most + (o.beyond?.().ms ?? 0) - (o.clock.now() - started)
      if (left > 0) timers.push(o.clock.after(left, late))
      else void halt("limit", `It worked longer than the ${o.limits.minutes} minutes it was allowed.`)
    }
    timers.push(o.clock.after(most, late))
    void log.ended.then(() => timers.push(o.clock.after(o.partingMs ?? 250, () => void halt("done", "The work was handed over."))))
    try {
      const ended = (await Promise.race([follow(), giveUp.promise])) ?? { why: "crash" as const, detail: "The harness did not stop when it was told to." }
      const { end, detail } = verdict(log, halted, ended, empty)
      return { end, detail, blockedOn: end === "blocked" ? log.finish?.blockedOn ?? "task" : null, ...(log.finish?.holds ? { holds: log.finish.holds } : {}), handoff: handoffOf(attempt, log, end, detail, said), ...(model === undefined ? {} : { model }), cost, tokens, turns, ms: o.clock.now() - started }
    } finally {
      for (const cancel of timers) cancel()
      tools.close()
      o.ledger.close(attempt)
    }
  }

  return { done: run(), send: (text) => session.send(text), stop: (why) => halt("stopped", why) }
}

/** What the agent handed over counts first, then why we stopped it, then how the program ended. */
function verdict(log: SessionLog, halted: { end: RunEnd; detail: string } | null, ended: { why: Extract<SessionEvent, { type: "ended" }>["why"]; detail: string }, empty: boolean): { end: RunEnd; detail: string } {
  if (log.finish !== null) return log.finish.status === "done" ? { end: "done", detail: "" } : { end: "blocked", detail: log.finish.blockedBecause }
  if (log.over) return { end: "no_finish", detail: "Its handover was not in the right form, twice." }
  if (halted !== null) return halted
  switch (ended.why) {
    case "final":
      if (empty) return { end: "unavailable", detail: "The model answered with nothing: no words, no step and no tokens." }
      return { end: "no_finish", detail: "It stopped without handing over its work." }
    case "crash":
      return { end: "crashed", detail: ended.detail }
    default:
      return { end: ended.why, detail: ended.detail }
  }
}

function handoffOf(attempt: number, log: SessionLog, end: RunEnd, detail: string, said: string): Handoff {
  const commands = [...log.commands]
  if (log.finish !== null) return { attempt, ...log.finish.handoff, commands, derived: false }
  return {
    attempt,
    summary: `Written by the engine, because the agent left no handover. ${detail}${said.trim() === "" ? "" : ` Its last words: ${said.trim().slice(-600)}`}`,
    done: [],
    notDone: ["Nothing was handed over, so treat all of the work as unchecked."],
    issues: end === "no_finish" || end === "limit" ? [] : [{ severity: "medium", what: detail, suggestion: "" }],
    files: [...log.files],
    next: "Look at the changed files and the last command before going on.",
    commands,
    derived: true,
  }
}
