// The tools every session is offered, in one fixed order, so that all sessions
// of a role send the model the same list and its prompt cache stays warm.

import type { CoreTool, Grant } from "../contract.ts"
import type { Clock } from "./clock.ts"
import { fileTools } from "./files.ts"
import type { Ledger } from "./ledger.ts"
import { good } from "./result.ts"
import { runTool } from "./run.ts"
import { s } from "./schema.ts"
import type { FactoryTool } from "./server.ts"
import { talkTools, type TalkDeps } from "./talk.ts"

export type CoreDeps = {
  /** The task as this session may see it: goal, what must be true, files, check. */
  task(grant: Grant): Promise<string>
  talk: TalkDeps
  ledger: Ledger
  clock: Clock
}

export function coreTools({ task, talk, ledger, clock }: CoreDeps): FactoryTool[] {
  return [
    { name: "task_get" satisfies CoreTool, hint: "Read your task again: the goal, what must be true at the end, and the files involved.", schema: s.object({}), effect: "read", run: async ({ grant }) => good(await task(grant)) },
    ...fileTools({ changed: (attempt, path) => ledger.of(attempt).file(path) }),
    runTool({ ran: (attempt, entry) => ledger.of(attempt).command(entry) }),
    ...talkTools(talk, ledger, clock),
  ]
}
