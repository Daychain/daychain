// What copies.ts and versions.ts have in common: one thing at a time, as a job of whoever asked, and what the service says of it. index.ts makes it.

import type { Database } from "bun:sqlite"
import type { Handlers } from "../../../api/contract"
import type { Name, Output } from "../../../api/operations"
import type { Ask, Said, Word } from "../../../linux/src/asked/ask"
import type { AdminState } from "../../../linux/src/contract"
import type { Keys } from "../backup/word"
import type { Engines } from "../engines/index"
import type { ServiceLog } from "../log"
import type { Jobs, Outside, SettingsNow, Troubles } from "../parts"
import type { Millis } from "../protocol"
import type { Sql } from "../store"
import type { Machine } from "./machine"
import type { OwnPart } from "./own"

export type KeepingOptions = {
  home: string; version: string; key: string; now: () => Millis
  settings: SettingsNow; log: ServiceLog; troubles: Troubles; outside: Outside; engines: Pick<Engines, "quiet" | "release">; jobs: Jobs
  records: { store: Sql; service: Database }
  /** What the vault's own key says of the vault that is here now. It waits until the service has tried to open it. */
  keys: { now(): Promise<Keys>; /** Before a copy: a recovery word that does not open the present keys is taken out of the way. */ fit(): Promise<void> }
  state(): AdminState
  /** api/, when it is there: what is being changed at this moment, and a pause for that. */
  calls(): { busy(except?: string): { calls: number; jobs: number }; pause(why: string | null): void } | null
  /** Ends the service in good order and hands its place to change.ts. Null when nobody can do that, as in a test. */
  leave: (() => void) | null
}
export type Work = Parameters<Parameters<Jobs["start"]>[2]>[0]
export type Made = Output<"jobs.get">
export type Trial = { would: string[]; possible: boolean; costs: null; files: never[]; why?: string }
export type Frame = {
  o: KeepingOptions
  machine: Machine
  /** The service stops. */
  ending: AbortSignal
  /** What is done at this moment, as a sentence. Null: nothing. */
  doing(): string | null
  /** For what takes a moment only and is no job. */
  during<T>(what: string, work: () => Promise<T>): Promise<T>
  when(time: Millis): string
  /** Null when this can begin now. */
  possible(word: Word): string | null
  cannotLeave(): string | null
  ask(word: Word, more: Partial<Ask>, own?: Partial<OwnPart>): Ask
  job(name: Name, by: Parameters<Jobs["start"]>[1]["by"], what: string, work: (work: Work, made: () => Made) => Promise<Said>): { data: Made; job: string }
  aside(work: Work, given: Ask, from?: number, to?: number): Promise<Said>
  /** Leaves the place to whoever exchanges the program or the data. Does not come back when it works. */
  exchange(work: Work, given: Ask, made: Made, who: string): Promise<Said>
  trial(would: string[], why: string | null): Trial
}
export type Part = { handlers: Handlers }
