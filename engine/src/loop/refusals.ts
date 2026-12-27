// Why work is sent back again and again, for the list of improvements of the
// service. The words are compared in memory/learn.ts, where lessons are made of
// the same mistakes, so that there is one answer to what the same mistake is.
// Nothing here changes anything.

import type { Attempt, Finding, Id, Millis, Role } from "../contract"
import type { Reader } from "../core"
import { hits, patterns, type Pattern } from "../memory/learn"

type Read = Pick<Reader, "judgedIn" | "findings">
export type Refusal = Pick<Pattern, "signature" | "reason" | "times" | "tasks" | "example"> & {
  /** Whose work it was, most of the time. */
  role: Role
  /** The latest time it happened. A later look with the same one here has seen nothing new. */
  last: string
}
/** Of so many tasks that somebody worked on in that time, so many were sent back for this. */
export type Often = { tasks: number; hit: number; /** How often the approved files of the factory changed in that time. */ factories: number }

export const historyIn = (read: Read, from: Millis, to: Millis): { attempts: Attempt[]; findings: Finding[] } => {
  const attempts = read.judgedIn(from, to), known = new Set(attempts.map(attempt => attempt.id))
  return { attempts, findings: [...new Set(attempts.map(attempt => attempt.goal))].flatMap(goal => read.findings(goal)).filter(finding => known.has(finding.by)) }
}

export function refusals(read: Read, from: Millis, to: Millis): Refusal[] {
  const history = historyIn(read, from, to), byId = new Map(history.attempts.map(attempt => [`attempt:${attempt.id}`, attempt]))
  return patterns({ ...history, tasks: [] }).map(({ signature, reason, times, tasks, example, evidence }) => {
    // The attempt that was refused is that of the one whose work it was. A finding is by whoever judged, and about the one who wrote the code.
    const roles = evidence.flatMap(ref => byId.get(ref)?.role ?? []).map(role => (role === "senior" ? "coder" : role)), most = [...Map.groupBy(roles, role => role)].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? "coder"
    return { signature, reason, times, tasks, example, role: most, last: evidence[0] ?? "" }
  })
}

export function refusedFor(read: Read, signature: string, from: Millis, to: Millis): Often {
  const history = historyIn(read, from, to), tasks = new Set<Id>(history.attempts.map(attempt => attempt.task!)), hit = new Set(hits(history).filter(one => one.signature === signature).map(one => one.task))
  return { tasks: tasks.size, hit: hit.size, factories: Math.max(0, new Set(history.attempts.map(attempt => attempt.factory)).size - 1) }
}
