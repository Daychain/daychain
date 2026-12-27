// What each role may do. The only place that decides it; the tool server checks
// the grant on every call. A prompt can never widen anything written here.

import type { Grant, Id, Profile, Role, TaskSpec } from "../contract"

/** The grant without the parts only the engine can fill in when the session starts. */
export type SessionGrant = Omit<Grant, "attempt" | "actor">

/** Looks things up in the indexed repository, so it needs no computer. */
const LOOK = ["tool_search", "tool_call", "context_search", "ref_load"]
/** What somebody at work does with the words of a person. They only work for a turn that she was given. */
const TALK = ["answer", "pass_on", "take_back", "hold", "tell_when", "object"]
const WORK = ["task_get", "read", "search", "edit", "write", "run", "say", "ask", "finish", ...LOOK, "memory_propose", "memory_dispute", ...TALK]

type Policy = Pick<Grant, "tools" | "source" | "run" | "sayTo" | "memory">
const writer: Policy = { tools: WORK, source: true, run: "any", sayTo: "task", memory: "propose" }
/** Answers with its final text. What a judge may read from memory is narrowed further in context/access.ts. */
const adviser: Policy = { tools: LOOK, source: true, run: "none", sayTo: "none", memory: "read" }

const POLICY: Record<Role, Policy> = {
  planner: adviser, tester: writer, coder: writer, senior: writer, reviewer: adviser, signer: adviser, rescuer: adviser, explorer: adviser,
  // It speaks for the state of the work, not for the code.
  orchestrator: { ...adviser, source: false },
  // It knows the product from outside only. Its tools belong to the validation run, not to this server.
  user_tester: { tools: [], source: false, run: "none", sayTo: "none", memory: "none" },
}

/** A session that only looks and answers. */
export const askGrant = (role: Role, task: Id | null): SessionGrant => ({ role, task, write: [], deny: [], ...structuredClone(POLICY[role]) })

/** A session that writes. A tester gets the test paths and never the code; a coder the other way round. */
export function writeGrant(role: "tester" | "coder" | "senior", task: Id, spec: TaskSpec, profile: Profile): SessionGrant {
  const [write, other] = role === "tester" ? [spec.testPaths, spec.paths] : [spec.paths, spec.testPaths]
  return { ...askGrant(role, task), write: [...write], deny: [...profile.paths.locked, ...other] }
}
