// Names that this machine gives to models. One name holds for every factory here, so whoever changes it changes who works and who judges in others too.
// What that is can be worked out for each of them before anything is written.

import type { MachineModels, ModelChoice, Naming, Provider, Result, Role, Where } from "./contract"
import { asksOf, known } from "./guard"
import { pickOf } from "./models"
import { read } from "./read"
import { type Draft, resolveFiles } from "./resolve"
import { JUDGES, MAKERS } from "./roles"
import { check } from "./spec"
import { no } from "./tried"

export type From = { choice: ModelChoice; provider: Provider | null } | null

/** The names with this one in it, or without it. */
export function withName(now: MachineModels, model: string, from: From): Result<MachineModels> {
  const names = { ...now.names }, providers = { ...now.providers }
  if (!from) { delete names[model]; return { ok: true, value: { version: 1, providers, names } } }
  const { choice, provider } = from
  if (provider && choice.provider) providers[choice.provider] = provider
  names[model] = choice
  const next = { version: 1 as const, providers, names }, [fault] = check("daychain#/$defs/models", next)
  if (fault) return no(`${fault.at.join(".")} ${fault.what}`, "Correct it, and try again.")
  const pick = pickOf({ short: model }, { providers: {}, machine: next })
  return "what" in pick ? no(pick.what, pick.fix) : { ok: true, value: next }
}

export async function naming(where: Where, model: string, from: From): Promise<Result<Naming>> {
  const { resolution, draft, files, site, state, machine } = await read(where), models = withName(state.models(), model, from)
  if (!models.ok) return models
  const after = resolveFiles(files, site, { ...machine, models: models.value }), all = [...new Set<Role>([...JUDGES, ...MAKERS, ...(Object.keys(after.factory?.crew ?? {}) as Role[])])]
  const picks = ({ factory }: Draft, role: Role): ModelChoice[] => (factory?.projects[0]?.profile.roles[role] ?? []).map(({ provider = null, ...pick }) => ({ ...pick, provider }))
  const roles = all.map(role => ({ role, judges: (JUDGES as Role[]).includes(role), before: picks(draft, role), after: picks(after, role) })).filter(({ before, after }) => after.length && JSON.stringify(before) !== JSON.stringify(after))
  // What was wrong before is not the fault of the name, and what waits already was asked already.
  const had = new Set(draft.problems.map(({ what }) => what)), same = ({ key, project, after }: Naming["asks"][number]): string => JSON.stringify([key, project, after]), waiting = new Set(resolution.asks.map(same))
  return { ok: true, value: {
    roles, problems: after.problems.filter(({ level, what }) => (level === "error" || level === "refused") && !had.has(what)),
    asks: after.factory ? asksOf(after.guarded, known(resolution.approval, state.kept()?.factory ?? null, after.guarded)).filter(ask => !waiting.has(same(ask))) : [],
  } }
}
