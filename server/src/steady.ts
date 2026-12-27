// Work that is done again and again, such as a look every few seconds. A fault in one round must end neither the service nor the rounds after it. It is
// told once and not at every round, and once more when it works again.

export type Steady = {
  /** Does the work. A fault is told and does not get out. True: it worked. */
  (work: () => unknown): Promise<boolean>
}
/** The parts of a process that lastResort() needs. */
type Falling = { on(event: "uncaughtException" | "unhandledRejection", hear: (reason: unknown) => void): unknown }

/**
 * What nobody caught anywhere. After that nobody knows what still works, so it is said once, in one line, and the service ends in good order. Whoever keeps
 * it running starts it again. Without this the process would end at once and leave the steps of its engines cut off.
 */
export function lastResort(process: Falling, { tell, end }: { tell(line: string): void; end(): Promise<unknown> }): void {
  let over = false
  const hear = (reason: unknown): void => {
    const why = reason instanceof Error ? reason.message : String(reason), where = reason instanceof Error ? /\n\s+at (.+)/.exec(reason.stack ?? "")?.[1] : undefined
    try { tell(`Something broke that nobody caught, so the service ends and has to be started again: ${why}${where ? ` (${where})` : ""}`) } catch {}
    if (over) return
    over = true
    void end().catch(() => {})
  }
  process.on("uncaughtException", hear)
  process.on("unhandledRejection", hear)
}

export type SteadyOptions = {
  /** What did not work, for the log: "Your answers could not be brought to the engines". */
  says: string
  tell(level: "info" | "error", line: string): void
}

export function steady({ says, tell }: SteadyOptions): Steady {
  let before: string | null = null
  // Whoever is told can fail as well, with a full disk for example. Nothing is left then that could be told.
  const say = (level: "info" | "error", line: string): void => { try { tell(level, line) } catch {} }
  return async work => {
    try {
      await work()
      if (before !== null) say("info", `${says}: that is over, it works again.`)
      before = null
      return true
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)
      if (why !== before) say("error", `${says}: ${why}`)
      before = why
      return false
    }
  }
}
