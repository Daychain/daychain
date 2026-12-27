// What the doctor finds. api/ looks at the computer. Only the service knows with which sign-in its engines work, so it answers for the model
// programs itself: a person who is signed in to Codex for their own work has not signed in the factory, and the other way round.

import type { ProjectPort } from "../../api/contract"
import type { Output } from "../../api/operations"
import { checksHere } from "../../api/src/checks"
import type { Programs } from "./engines/programs"

type Check = Output<"factory.doctor">["lines"][number]
const IDS: Record<string, string> = { "Claude Code": "claude-code", Codex: "codex" }

export async function checksOf({ home, ports, programs, signal }: { home: string; ports: ProjectPort[]; programs: Pick<Programs, "account">; signal: AbortSignal }): Promise<Check[]> {
  const lines = await checksHere({ home, ports: ports as Parameters<typeof checksHere>[0]["ports"], signal })
  return Promise.all(lines.map(async line => {
    const id = IDS[line.what], account = id === undefined ? null : await programs.account(id, true).catch(() => null)
    if (!account) return line
    const there = !/not installed/.test(account.says)
    return { ...line, ok: account.state === "ok", must: false, found: account.says, fix: account.state === "ok" ? null : there ? `Only needed when workers use it. Sign the factory in with accounts.sign_in and ${JSON.stringify(id)}.` : `Only needed when workers use it. Install ${line.what} and sign the factory in to it once.` }
  }))
}
