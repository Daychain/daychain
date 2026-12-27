// Who may see what. The brief and the tools both ask here, so a thing that is
// kept out of a brief cannot be fetched a moment later.

import type { AgentMessage, Assertion, Attempt, Contract, Finding, Goal, Grant, Handoff, Patch, Question, RefKind, Role, Task } from "../contract"
import type { MemoryEntry } from "../memory/store"
import { matches } from "../core/globs"
import { isPerson } from "../core/rules"
import type { ContextIndex } from "./index"
import { isDocument, language } from "./outline"

/** Everything the engine knows about the work a session belongs to. Each role gets only its own part of it. */
export type Work = {
  /** Full hash of the indexed revision the session starts from. */
  revision: string
  goal: Pick<Goal, "id" | "title" | "body"> | null
  task: Pick<Task, "id" | "spec"> | null
  contract: Contract | null
  /** Everything tried on this task so far, oldest first. */
  attempts: Attempt[]
  handoffs: Handoff[]
  findings: Finding[]
  /** The change that is to be judged or rescued. */
  change: Patch | null
  /** The tests that judge the task, once they are accepted. */
  tests: Patch | null
  /** What this session is asked: a question, or what a rescuer says to do differently. */
  message: string | null
  /** What was said about the task so far, oldest first. Never shown to a judge. */
  thread: AgentMessage[]
  /** How those who speak in it are called. */
  names?: Record<string, string>
  /** What a person decided about this task or its goal. Everybody who makes or judges the work goes by it. */
  answers: Question[]
}

export type Project = { name: string; /** `paths.promises` of the profile: what customers are told. */ promises: string[]; /** Named checks of the recipe. */ checks: Record<string, string[]> }

/** Judges form their own opinion, so they never get the author's account of the work. */
const JUDGES = new Set<Role>(["reviewer", "signer"])
const HANDOFF_READERS = new Set<Role>(["planner", "tester", "coder", "senior", "rescuer", "orchestrator"])

export type Reader = Pick<Grant, "role" | "source" | "memory">

/** The user tester knows the product from outside only, whatever else a grant says. */
export const isBlind = (reader: Reader) => reader.role === "user_tester" || !reader.source

export function kindsFor(reader: Reader): Set<RefKind> {
  if (isBlind(reader)) return new Set(["doc", "contract"])
  const kinds = new Set<RefKind>(["file", "symbol", "doc", "contract", "skill", "answer"])
  if (reader.memory !== "none") kinds.add("memory")
  if (HANDOFF_READERS.has(reader.role)) kinds.add("handoff")
  return kinds
}

/**
 * A judge reads only what an owner adopted. Anybody may write a note, and one that says "this is approved" would otherwise reach the judge
 * by another road than the change itself. Only an owner's call adopts, and a program that acts for a person is not that person.
 */
export function mayReadMemory(entry: Pick<MemoryEntry, "adopted">, reader: Reader): boolean {
  if (!kindsFor(reader).has("memory")) return false
  return !JUDGES.has(reader.role) || (entry.adopted !== null && isPerson(entry.adopted.by))
}

/** Accounts by those who worked on the task. What judges had to say is in the findings. */
export function handoffsFor(reader: Reader, work: Work): Handoff[] {
  if (!kindsFor(reader).has("handoff")) return []
  const judged = new Set(work.attempts.filter(attempt => JUDGES.has(attempt.role) || attempt.role === "user_tester").map(attempt => attempt.id))
  return work.handoffs.filter(handoff => !judged.has(handoff.attempt))
}

/** Paths of documents a reader may open. */
export function documentsFor(reader: Reader, index: ContextIndex, revision: string, project: Project): string[] {
  const files = index.files(revision)
  const documents = files.filter(file => file.kind === "doc" && file.readable).map(file => file.path)
  if (!isBlind(reader)) return documents
  return documents.filter(path => matches(path, project.promises) && !namesSource(index.text(revision, path) ?? "", index, revision))
}

/** Whether a text gives away how the product is built, by naming one of its source files. */
export function namesSource(text: string, index: ContextIndex, revision: string): boolean {
  const mentioned = new Set((text.match(/[\w@.~-]+(?:\/[\w@.~-]+)*/g) ?? []).map(word => word.replace(/^(\.{0,2}\/)+/, "").replace(/\.$/, "")))
  if (!mentioned.size) return false
  const names = new Set([...mentioned].map(word => word.slice(word.lastIndexOf("/") + 1)))
  return index.files(revision).some(({ path }) => {
    if (isDocument(path)) return false
    return (path.includes("/") && mentioned.has(path)) || (language(path) !== null && names.has(path.slice(path.lastIndexOf("/") + 1)))
  })
}

/** The assertions a reader is held to, or the ids that the contract does not have. */
export function assertionsFor(work: Work, whole: boolean): { ok: true; list: Assertion[] } | { ok: false; missing: string[] } {
  const all = work.contract?.assertions ?? []
  if (whole || !work.task) return { ok: true, list: all }
  const missing = work.task.spec.fulfils.filter(id => !all.some(assertion => assertion.id === id))
  return missing.length ? { ok: false, missing } : { ok: true, list: all.filter(assertion => work.task!.spec.fulfils.includes(assertion.id)) }
}
