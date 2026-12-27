// One session of a model that tries the product, through any harness of the
// engine. It gets one set of tools and nothing else, and it always ends.

import type { HarnessProvider, ModelPick, Session, SessionEvent } from "../contract.ts"
import { openToolServer, type ToolList } from "./tool-server.ts"

/** Time to end by itself once there is nothing left to do. Some programs say only then what they used. */
const partingMs = 20_000
/** Time a harness gets to end a session after it was told to stop. */
const stopMs = 10_000

export type Usage = Extract<SessionEvent, { type: "usage" }>

/** The model that tests, and how it is reached. */
export type Tester = { provider: HarnessProvider; pick: ModelPick }

export type TesterSession = {
  system: string
  brief: string
  /** All the session can do. */
  tools: ToolList
  /** `turns` counts replies of the model. */
  limits: { minutes: number; turns: number; usd: number }
  /** Resolves when the tools have nothing left to do. */
  over: Promise<unknown>
  /** Fires when nobody waits for the session any more. */
  signal: AbortSignal
  onUsage(usage: Usage): void
}

export type TesterEnd = {
  /** Only "final" is a normal end. */
  why: "final" | "limit" | "crash" | "unavailable"
  detail: string
}

/** Never rejects: whatever goes wrong is how the session ended. */
export async function runTester({ provider, pick }: Tester, o: TesterSession): Promise<TesterEnd> {
  const server = openToolServer(o.tools)
  const timers: ReturnType<typeof setTimeout>[] = []
  const after = (ms: number, then: () => void) => void timers.push(setTimeout(then, ms))
  const gone = Promise.withResolvers<TesterEnd>()
  let session: Session | null = null
  let halted: TesterEnd | null = null
  let settled = false
  let turns = 0
  let usd = 0

  function halt(end: TesterEnd): void {
    if (halted !== null) return
    halted = end
    // From here on the session can do nothing, whatever its program still tries.
    void server.close()
    session?.stop(end.detail || "The check is over.").catch(() => {})
    after(stopMs, () => gone.resolve(end))
  }
  /** What happens after the verdict changes nothing about it. */
  const limit = (detail: string) => halt(settled ? { why: "final", detail: "" } : { why: "limit", detail })
  const stop = () => halt({ why: "crash", detail: "The run was stopped." })

  function count(usage: Usage): void {
    o.onUsage(usage)
    usd += usage.cost
    // An event with only a cost corrects earlier ones. Every other one is a reply of the model.
    if (usage.cost === 0 || usage.fresh + usage.cached + usage.output > 0) turns++
    if (usd > o.limits.usd) limit(`It spent more than the $${o.limits.usd} it was allowed.`)
    else if (turns > o.limits.turns) limit(`It used more than the ${o.limits.turns} turns it was allowed.`)
  }

  async function follow(events: Session["events"]): Promise<TesterEnd> {
    for await (const event of events) {
      if (event.type === "usage") count(event)
      if (event.type !== "ended") continue
      const { why, detail } = event
      // A program that used something of its own reports this as well, and then nothing it did counts.
      if (why === "unavailable") return { why, detail }
      return halted ?? { why: why === "stopped" ? "crash" : why, detail }
    }
    return halted ?? { why: "crash", detail: "The harness stopped without saying why." }
  }

  try {
    const { url, token } = server
    if (o.signal.aborted) return { why: "crash", detail: "The run was stopped." }
    session = provider.start({ attempt: 0, pick, system: o.system, brief: o.brief, tools: { url, token }, limits: o.limits })
    o.signal.addEventListener("abort", stop)
    after(o.limits.minutes * 60_000, () => limit(`It did not end within its ${o.limits.minutes} minutes.`))
    void o.over.then(() => {
      settled = true
      after(partingMs, () => halt({ why: "final", detail: "" }))
    })
    return await Promise.race([follow(session.events), gone.promise])
  } catch (error) {
    const end: TesterEnd = { why: "crash", detail: `${provider.id} failed: ${(error as Error).message}` }
    halt(end)
    return end
  } finally {
    o.signal.removeEventListener("abort", stop)
    for (const timer of timers) clearTimeout(timer)
    await server.close()
  }
}
