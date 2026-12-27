// Which model programs may be used. One that cannot show that its own tools are
// off is never started, whatever the profile says.

import type { HarnessCaps, HarnessProvider, Millis, ModelPick } from "../contract"

/** One that was not usable is looked at again after this long, for example after a sign-in. */
const AGAIN_MS = 60_000

export type Harnesses = ReturnType<typeof createHarnesses>

export function createHarnesses(providers: HarnessProvider[], now: () => Millis) {
  const known = new Map<string, { caps: HarnessCaps; at: Millis }>()
  const byId = new Map(providers.map(provider => [provider.id, provider]))
  if (byId.size !== providers.length) throw new Error("Two harnesses have the same name.")
  const problem = (id: string): string | null => {
    const caps = known.get(id)?.caps
    if (!byId.has(id)) return `There is no harness called ${id}.`
    if (!caps) return `${id} has not been checked yet.`
    if (!caps.ok) return caps.reason || `${id} cannot be used.`
    return caps.toolsOff ? null : `${id} cannot show that its own tools are switched off, so it is not used.`
  }

  return {
    problem,
    /** Why it can never run this one, also before anything was checked. Null for a harness that is not here: another start may have it. */
    refuses: (pick: ModelPick): string | null => { const provider = byId.get(pick.harness); return provider?.refuses?.(pick) ?? (pick.provider && provider && !provider.refuses ? `${pick.harness} cannot use providers.` : null) },
    /** Whether the dollars it reports for this one mean something. */
    prices: (pick: ModelPick): boolean => byId.get(pick.harness)?.prices?.(pick) ?? true,
    async look(): Promise<void> {
      await Promise.all(providers.map(async provider => {
        const last = known.get(provider.id)
        if (last && (problem(provider.id) === null || now() - last.at < AGAIN_MS)) return
        const caps = await provider.probe().catch((error: Error): HarnessCaps => ({ ok: false, reason: `${provider.id} could not be checked: ${error.message}`, version: "", steer: false, metered: false, toolsOff: false }))
        known.set(provider.id, { caps, at: now() })
      }))
    },
    use(pick: ModelPick): { provider: HarnessProvider; caps: HarnessCaps } {
      const fault = problem(pick.harness)
      if (fault) throw new Error(fault)
      return { provider: byId.get(pick.harness)!, caps: known.get(pick.harness)!.caps }
    },
    /** What is wrong with each, when none can be used. Null as long as one can. */
    none: (): string | null => (providers.some(provider => problem(provider.id) === null) ? null : providers.map(provider => problem(provider.id)).join(" ") || "No harness is set up."),
  }
}
