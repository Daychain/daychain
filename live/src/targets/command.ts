// The small interface for others: a program of the owner or of an add-on that puts
// releases somewhere. It gets one line of JSON and answers with one line, the same
// questions that the keeper of a server is asked. It runs in a sealed computer that
// reaches its own hosts only, and everything it says is only data.
//
//   {"v":1,"ask":"look"}                         -> {"ok":true,"value":{"lines":[...],"can":{...}}}
//   {"v":1,"ask":"order","order":{...}}          -> {"ok":true,"value":{"state":"running","says":"..."}}
//   {"v":1,"ask":"report","order":"live-14"}     -> the same, as often as it is asked
//   {"v":1,"ask":"state","place":"acme.shop.live"}
//   {"v":1,"ask":"logs","place":"...","most":200}
//   anything it cannot do                        -> {"ok":false,"says":"why, in plain words"}

import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ComputerDriver } from "../../../engine/src/computer/contract"
import { pickDriver } from "../../../engine/src/computer/registry"
import { redact } from "../../../engine/src/secrets"
import { oneLine } from "../../../engine/src/text"
import { type Handed, LIVE_STEPS, type LivePlace, type LogLine, type Order, type OrderReport, type PlaceId, type PlaceState, type StepLine, type Target, type TargetCan, type TargetFacts, type TargetRef } from "../../contract"
import { spelled, Stop } from "../words"

/** Gives the program one line and returns what it wrote. */
export type RunProgram = (line: string, secrets: ReadonlyMap<string, string>) => Promise<string>

type Raw = Record<string, unknown>
const record = (value: unknown): Raw => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : {})
const rows = (value: unknown, most: number): Raw[] => (Array.isArray(value) ? value.slice(0, most).map(record) : [])
const text = (value: unknown, most = 300): string => (typeof value === "string" ? oneLine(redact(value), most) : "")
const one = <T extends string>(value: unknown, of: readonly T[], other: T): T => (of.includes(value as T) ? (value as T) : other)
const when = (value: unknown, now: number): number => (typeof value === "number" && Number.isFinite(value) && value > 0 && value <= now + 60_000 ? Math.floor(value) : now)

/** Whatever it claims, a sentence of its own is marked as such. Nobody may take it for the word of Daychain. */
const its = <T extends string | null>(value: unknown, other: T): string | T => { const said = text(value); return said ? `It says: ${said}` : other }
/** The number of a release has a fixed form. Anything else is not one. */
const release = (value: unknown): string | null => (typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,30}$/.test(value) ? value : null)

export function commandTarget(ref: Extract<TargetRef, { kind: "command" }>, run: RunProgram, o: { place(id: PlaceId): LivePlace | null; now?(): number }): Target {
  const now = o.now ?? Date.now
  async function ask(question: Raw, secrets: ReadonlyMap<string, string> = new Map()): Promise<Raw> {
    const said = await run(`${JSON.stringify({ v: 1, ...question })}\n`, secrets)
    if (said.length > 1024 * 1024) throw new Stop("The program for this target wrote far too much.")
    const line = said.split("\n").map(part => part.trim()).filter(Boolean).at(-1)
    let answer: Raw
    try { answer = record(JSON.parse(line ?? "")) } catch { throw new Stop("The program for this target did not answer in the agreed form.") }
    if (answer.ok !== true) throw new Stop(its(answer.says, "The program for this target could not do it."))
    return record(answer.value)
  }
  const reportOf = (value: Raw, id: string, place: PlaceId): OrderReport => ({
    // The number and the place are ours. What it says about them does not count.
    id, place, state: one(value.state, ["waiting", "running", "done", "undone", "failed"] as const, "failed"), says: its(value.says, "It gave no reason."), needs: its(value.needs, null), again: false, found: null,
    steps: rows(value.steps, LIVE_STEPS.length).filter(step => LIVE_STEPS.includes(step.step as never)).map((step): StepLine => ({ step: step.step as StepLine["step"], state: one(step.state, ["begun", "done", "failed", "skipped"] as const, "failed"), at: when(step.at, now()), ms: typeof step.ms === "number" && step.ms >= 0 ? step.ms : null, says: its(step.says, "") })),
  })
  const places = new Map<string, PlaceId>()
  /** After a new start of the factory only the program knows for which place an order was. It is believed when the owner gave it that place. */
  const mine = (value: unknown): PlaceId => (typeof value === "string" && value.length <= 200 && spelled(o.place(value)?.target) === spelled(ref) && o.place(value)!.id === value ? value : "")
  return {
    ref,
    async look(): Promise<TargetFacts> {
      const value = await ask({ ask: "look" }), can = record(value.can), yes = (name: keyof TargetCan) => can[name] === true
      const lines = rows(value.lines, 20).map(line => ({ what: `What it calls "${text(line.what, 60)}"`, ok: line.ok === true, found: its(line.found, ""), fix: its(line.fix, null) }))
      return { at: now(), ok: value.ok !== false && lines.every(line => line.ok), lines, system: null, ports: [], can: { trial: yes("trial"), withoutGap: yes("withoutGap"), goBack: one(can.goBack, ["at_once", "by_doing_it_again", "no"] as const, "no"), copyData: yes("copyData"), domains: yes("domains"), logs: yes("logs"), watch: yes("watch") } }
    },
    async bring(release) { await ask({ ask: "bring", release }) },
    async order(order: Order, handed: Handed) { places.set(order.id, order.place); return reportOf(await ask({ ask: "order", order }, handed.secrets), order.id, order.place) },
    async report(id) { const value = await ask({ ask: "report", order: id }); return Object.keys(value).length ? reportOf(value, id, places.get(id) ?? mine(value.place)) : null },
    async state(place): Promise<PlaceState | null> {
      const known = o.place(place)
      if (!known) return null
      const value = await ask({ ask: "state", place }), before = record(value.before), older = release(before.release)
      return {
        place, release: release(value.release), since: value.since === undefined ? null : when(value.since, now()), looked: now(), says: its(value.says, "The program says nothing about it."),
        // "well" is what it claims. Nobody here has looked.
        does: one(value.does, ["well", "badly", "down", "stopped", "starting", "unknown"] as const, "unknown"), with: null, left: [],
        before: older ? { release: older, data: one(before.data, ["kept", "lost_since_copy", "not_possible"] as const, "not_possible"), copy: null, wait: null } : null, settingsBefore: null, copied: null, faults: [], addresses: known.addresses, now: null, normal: null, order: null,
      }
    },
    async *events() {},
    async logs(place, how): Promise<LogLine[]> {
      const value = await ask({ ask: "logs", place, ...how })
      return rows(value.lines, Math.min(how.most, 2_000)).map(line => ({ at: when(line.at, now()), release: release(line.release) ?? "", service: text(line.service, 40), from: one(line.from, ["out", "err"] as const, "out"), text: text(line.text, 2_000) }))
    },
    close: async () => {},
  }
}

/** Runs it in a sealed computer of the engine, a fresh one for each question. */
export function inComputer(ref: Extract<TargetRef, { kind: "command" }>, o: { drivers: ComputerDriver[]; approvedHosts: readonly string[] }): RunProgram {
  return async (line, secrets) => {
    const recipe = { image: ref.image, workdir: "/work", setup: [], services: [], checks: {}, env: {}, secrets: ref.secrets.filter(name => secrets.has(name)), allowHosts: ref.hosts, limits: { memoryMb: 256, cpus: 1, pids: 128, minutes: 30, diskMb: 512 } }
    const nothing = mkdtempSync(join(tmpdir(), "daychain-target-"))
    try {
      const computer = await (await pickDriver(o.drivers, recipe)).create({ recipe, source: nothing, lease: "live-target", approvedHosts: o.approvedHosts, secrets: Object.fromEntries(secrets) })
      try {
        const { exitCode, stdout, timedOut } = await computer.exec(ref.command, { stdin: line, timeoutMs: 25 * 60_000 })
        if (timedOut) throw new Stop("The program for this target took too long.")
        if (exitCode !== 0) throw new Stop(`The program for this target ended with an error (exit code ${exitCode}).`)
        return stdout
      } finally { await computer.destroy() }
    } finally { rmSync(nothing, { recursive: true, force: true }) }
  }
}
