// What the engine itself saw happen in each session. The Handoff is filled from
// here, so an agent cannot claim a command it never ran.

import type { Finish, Handoff } from "../contract.ts"

const mostCommands = 200
/** A command as it is written down: long arguments are cut. Whoever looks for one in a handover compares it in this form. */
export const noted = (command: readonly string[]): string[] => command.map((part) => part.slice(0, 300))

export type SessionLog = {
  readonly commands: Handoff["commands"]
  readonly files: ReadonlySet<string>
  /** Set by an accepted `finish`. */
  readonly finish: Finish | null
  /** True once `finish` was accepted or used up. Nothing more may happen in the session. */
  readonly over: boolean
  /** Resolves when `over` becomes true. */
  readonly ended: Promise<void>
  /** Refused answers to `finish`. */
  faults: number
  /** Questions put to a person. */
  questions: number
  /** It was told that its tests prove nothing as they are. That is said once. */
  doubted: boolean
  command(entry: Handoff["commands"][number]): void
  file(path: string): void
  end(finish: Finish | null): void
}

export type Ledger = {
  open(attempt: number): SessionLog
  of(attempt: number): SessionLog
  close(attempt: number): void
}

export function createLedger(): Ledger {
  const logs = new Map<number, SessionLog>()
  return {
    open(attempt) {
      if (logs.has(attempt)) throw new Error(`Attempt ${attempt} already has an open session.`)
      const log = createLog()
      logs.set(attempt, log)
      return log
    },
    of(attempt) {
      const log = logs.get(attempt)
      if (log === undefined) throw new Error(`Attempt ${attempt} has no open session.`)
      return log
    },
    close: (attempt) => void logs.delete(attempt),
  }
}

function createLog(): SessionLog {
  const commands: Handoff["commands"] = []
  const files = new Set<string>()
  const { promise: ended, resolve } = Promise.withResolvers<void>()
  let finish: Finish | null = null
  let over = false
  return {
    commands,
    files,
    ended,
    faults: 0,
    questions: 0,
    doubted: false,
    get finish() {
      return finish
    },
    get over() {
      return over
    },
    command(entry) {
      commands.push({ ...entry, command: noted(entry.command) })
      if (commands.length > mostCommands) commands.shift()
    },
    file: (path) => void files.add(path),
    end(answer) {
      if (over) return
      finish = answer
      over = true
      resolve()
    },
  }
}
