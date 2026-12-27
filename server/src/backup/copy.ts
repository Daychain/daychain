// The process that makes, opens or removes a copy on a computer, beside the service that goes on. The service starts it with the number of a request and
// reads what it writes beside that. It is no part of the service, because reading and comparing everything would hold up whoever talks to it.

import { type Ask, readAsks, writeSaid } from "../../../linux/src/asked/ask"
import { carryOut, type Outcome } from "../../../linux/src/asked/carry-out"
import { aloneAfter } from "../../../linux/src/commands/lock"
import { plainly } from "../../../linux/src/update/files"
import { handsBy } from "../../../linux/src/update/hands"
import type { Service } from "../../../linux/src/update/service"
import { stateHome } from "../config"
import { FULL, ownOf } from "../update/own"
import { limits, step } from "../update/pace"
import { computer } from "../update/places"

/** The service is not touched by any of this. */
export const still: Service = { start: async () => {}, stop: async () => {}, wanted: async () => true, restarts: async () => 0, state: async () => null, guard: async () => {} }

/** Gives the exit code. */
export async function copyNow([id = ""]: string[]): Promise<number> {
  // When the service is gone, nobody waits for it any more. What is halfway has no name yet, and the next copy clears it away.
  void (async () => { try { for await (const _ of Bun.stdin.stream()) { /* Nothing is said here. */ } } catch { /* The same. */ } process.exit(1) })()
  const { data } = computer(stateHome()), ask = readAsks(data).find(ask => ask.id === id)
  if (!ask) { console.error("The service starts this by itself."); return 2 }
  const end = await outcomeOf(ask)
  try {
    if ("error" in end) writeSaid(data, id, { v: 1, says: end.error, part: null, ended: Date.now(), result: null, error: end.error })
    else writeSaid(data, id, { v: 1, says: end.says, part: 1, ended: Date.now(), result: end.result, error: null })
  } catch (error) { console.error(`copy: ${plainly(error)}`); return ["ENOSPC", "EDQUOT"].includes((error as { code?: string }).code ?? "") ? FULL : 1 }
  return 0
}
async function outcomeOf(ask: Ask): Promise<Outcome> {
  const where = computer(stateHome(), ownOf(ask).copies), hands = handsBy(where)
  try {
    return await aloneAfter(where, () => carryOut({
      where, service: still, hands, handsOf: () => hands, limits, step, key: null, enough: new AbortController().signal, now: Date.now, file: null, say: text => console.log(`copy: ${text}`),
      tell: (says, part) => writeSaid(where.data, ask.id, { v: 1, says, part: part ?? null, ended: null, result: null, error: null }),
    }, ask))
  } catch (error) { return { error: (error as Error).message } }
}
