// Which makers of models this factory has, one line for each, as the first start shows them too.

import { useMemo } from "react"
import { useCalls, useCan, useRead, type Problem } from "../calls"
import { linesOf, type Line } from "../start/choose"
import { PAGE } from "../start/look"

export function useMakers(): { makers: readonly Line[] | null; why: Problem | null; again: () => void } {
  const { reads } = useCalls()
  const mayProviders = useCan("providers.list")
  const mayAccounts = useCan("accounts.list")
  const mayModels = useCan("models.list")
  const all = [mayProviders, mayAccounts, mayModels].every((can) => can === "yes" || can === "away")
  const providers = useRead("providers.list", all ? PAGE : null)
  const accounts = useRead("accounts.list", all ? PAGE : null)
  const models = useRead("models.list", all ? PAGE : null)
  const makers = useMemo(() => (providers.data && accounts.data && models.data ? linesOf(providers.data.items, accounts.data.items, models.data.items) : null), [providers.data, accounts.data, models.data])
  const failed = [providers, accounts, models].find(({ is }) => is === "failed")
  return { makers, why: failed?.is === "failed" ? failed.why : null, again: () => reads.again() }
}

/** "Claude Code can work. Nobody is signed in to Codex." Only what is worth a sentence. */
export function howModels(makers: readonly Line[]): string {
  const names = (is: Line["is"]): string => new Intl.ListFormat("en").format(makers.filter((each) => each.is === is).map(({ name }) => name))
  const [ready, out, limit, silent] = [names("ready"), names("signed-out"), names("limit"), names("silent")]
  return [ready ? `${ready} can work.` : "No model can work yet.", out && `Nobody is signed in to ${out}.`, limit && `The limit of ${limit} is reached.`, silent && `${silent} does not answer.`].filter(Boolean).join(" ")
}
