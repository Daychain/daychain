// Work the engine starts by itself: on a schedule or when something happens.
// This file decides when and how often. What a run does is up to the runner it
// is given, which has to bound its own time and money by the limits it gets.

import type { Principal, Id, Millis } from "../contract"
import { isPerson } from "../core/rules"
import { cronFault, nextTime } from "./cron"

export type AutomationEvent = "signal" | "merged" | "parked" | "goal_done" | "idle"
export type Trigger = { type: "schedule"; cron: string; zone: string } | { type: "event"; event: AutomationEvent }

export type Automation = {
  id: Id
  name: string
  trigger: Trigger
  /** What the runner is asked to do, for example { kind: "report", text: "outcomes" }. */
  action: { kind: string; text: string }
  /** "failing" after three failures in a row; stays off until a person resumes it. */
  state: "active" | "paused" | "failing"
  limits: { usdPerRun: number; runsPerDay: number }
  by: Principal
  nextRun: Millis | null
  failures: number
}

export type AutomationRun = {
  id: Id
  automation: Id
  at: Millis
  ended: Millis | null
  cause: "schedule" | "catch-up" | "event" | "person"
  /** The event's own data, as given. Untrusted. */
  data: string
  state: "running" | "done" | "failed" | "skipped"
  note: string
  cost: number
  /** Skips for one reason in a row are one record. */
  times: number
}

export interface AutomationStore {
  automations(): Automation[]
  automation(id: Id): Automation | null
  saveAutomation(automation: Automation): void
  /** Inserts or replaces by id. */
  saveRun(run: AutomationRun): void
  lastRun(automation: Id): AutomationRun | null
  openRuns(): AutomationRun[]
  /** Runs that really started since then, whatever came of them. Skipped ones do not count. */
  startedSince(automation: Id, since: Millis): number
}

export interface AutomationRunner {
  run(automation: Automation, run: AutomationRun): Promise<{ ok: boolean; note: string; cost: number }>
}

const DAY = 86_400_000, FAILURES = 3
/** A timer is never exact. Later than this means the engine was not running. */
const LATE = 5 * 60_000

export type NewAutomation = Pick<Automation, "name" | "trigger" | "action" | "limits">

export function createAutomations(deps: { store: AutomationStore; runner: AutomationRunner; now: () => Millis; newId: () => Id }) {
  const { store, runner, now } = deps
  const busy = new Set<Id>()
  const following = (trigger: Trigger): Millis | null => (trigger.type === "schedule" ? nextTime(trigger.cron, trigger.zone, now()) : null)

  function skip(automation: Automation, cause: AutomationRun["cause"], data: string, note: string): AutomationRun {
    const last = store.lastRun(automation.id)
    const run: AutomationRun = last?.state === "skipped" && last.note === note
      ? { ...last, times: last.times + 1, ended: now() }
      : { id: deps.newId(), automation: automation.id, at: now(), ended: now(), cause, data, state: "skipped", note, cost: 0, times: 1 }
    store.saveRun(run)
    return run
  }

  async function start(automation: Automation, cause: AutomationRun["cause"], data: string): Promise<AutomationRun> {
    if (busy.has(automation.id)) return skip(automation, cause, data, "The run before it was still going.")
    if (store.startedSince(automation.id, now() - DAY) >= automation.limits.runsPerDay) return skip(automation, cause, data, `It already ran ${automation.limits.runsPerDay} times in the last 24 hours, which is its limit.`)
    busy.add(automation.id)
    const run: AutomationRun = { id: deps.newId(), automation: automation.id, at: now(), ended: null, cause, data, state: "running", note: "", cost: 0, times: 1 }
    try {
      store.saveRun(run)
      const result = await runner.run(automation, run).catch((error: unknown) => ({ ok: false, note: error instanceof Error ? error.message : String(error), cost: 0 }))
      const over = result.cost > automation.limits.usdPerRun
      return finish(run, { ok: result.ok && !over, cost: result.cost, note: over ? `It cost $${result.cost.toFixed(2)}, above its limit of $${automation.limits.usdPerRun.toFixed(2)}. ${result.note}`.trim() : result.note })
    } finally { busy.delete(automation.id) }
  }

  function finish(run: AutomationRun, result: { ok: boolean; note: string; cost: number }): AutomationRun {
    const ended: AutomationRun = { ...run, ended: now(), state: result.ok ? "done" : "failed", note: result.note, cost: result.cost }
    store.saveRun(ended)
    // Read again: a person may have paused it while it ran.
    const current = store.automation(run.automation)
    if (current) {
      const failures = result.ok ? 0 : current.failures + 1
      store.saveAutomation({ ...current, failures, state: failures >= FAILURES && current.state === "active" ? "failing" : current.state })
    }
    return ended
  }

  return {
    create(wanted: NewAutomation, actor: Principal): { ok: true; automation: Automation } | { ok: false; note: string } {
      const { name, trigger, limits } = wanted
      if (!isPerson(actor)) return { ok: false, note: "Only a person sets up an automation." }
      if (!name.trim()) return { ok: false, note: "Give the automation a name." }
      if (!(limits.usdPerRun > 0) || !Number.isInteger(limits.runsPerDay) || limits.runsPerDay < 1) return { ok: false, note: "Give a limit above zero for the cost per run and the runs per day." }
      const fault = trigger.type === "schedule" ? cronFault(trigger.cron, trigger.zone) : null
      if (fault) return { ok: false, note: fault }
      const automation: Automation = { ...wanted, id: deps.newId(), state: "active", by: actor, nextRun: following(trigger), failures: 0 }
      store.saveAutomation(automation)
      return { ok: true, automation }
    },

    /** Once, when the engine starts: a run that was cut off counts as failed. */
    recover(): void {
      for (const run of store.openRuns()) finish(run, { ok: false, note: "The engine stopped during this run.", cost: run.cost })
    },

    /** Starts everything that is due. However many times were missed, each automation runs once. */
    async tick(): Promise<AutomationRun[]> {
      const due = store.automations().filter(a => a.state === "active" && a.nextRun !== null && a.nextRun <= now())
      return Promise.all(due.map(automation => {
        const late = now() - (automation.nextRun ?? now()) > LATE
        // Moved on before the run, so a crash in the middle cannot make it run again and again.
        const moved = { ...automation, nextRun: following(automation.trigger) }
        store.saveAutomation(moved)
        return start(moved, late ? "catch-up" : "schedule", "")
      }))
    },

    /** `data` comes from outside and is passed on as text only. */
    async happened(event: AutomationEvent, data: string): Promise<AutomationRun[]> {
      const listening = store.automations().filter(a => a.state === "active" && a.trigger.type === "event" && a.trigger.event === event)
      return Promise.all(listening.map(automation => start(automation, "event", data)))
    },

    async runNow(id: Id, actor: Principal): Promise<AutomationRun | { note: string }> {
      const automation = store.automation(id)
      if (!isPerson(actor)) return { note: "Only a person starts an automation by hand." }
      return automation ? start(automation, "person", "") : { note: "There is no such automation." }
    },

    setState(id: Id, state: "active" | "paused", actor: Principal): { ok: boolean; note: string } {
      const automation = store.automation(id)
      if (!isPerson(actor)) return { ok: false, note: "Only a person pauses or resumes an automation." }
      if (!automation) return { ok: false, note: "There is no such automation." }
      store.saveAutomation({ ...automation, state, failures: state === "active" ? 0 : automation.failures, nextRun: following(automation.trigger) })
      return { ok: true, note: "" }
    },
  }
}
