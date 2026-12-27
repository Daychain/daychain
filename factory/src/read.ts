// Reads a factory once: its tree, the state folder, and what the owner said yes to.

import type { Ask, Problem, Resolution, ResolvedFactory, Setting, Value, Where } from "./contract"
import { version } from "./box"
import { type Files, FilesFault, readFolder, same } from "./files"
import { asksOf, fields, known, strictest, protections, weaker } from "./guard"
import { type Draft, type Machine, resolveFiles, sealed, share, type Site } from "./resolve"
import { siteOf } from "./site"
import { approvalDigest, type Kept, State } from "./state"

export type Reading = { resolution: Resolution; draft: Draft; files: Files; site: Site; state: State; machine: Machine }

const NOTHING: Omit<Draft, "problems"> = { factory: null, settings: [], guarded: [], base: null, library: null, lock: null }

export async function read(where: Where): Promise<Reading> {
  const state = new State(where), site = siteOf(where.tree), machine = state.machine()
  let files: Files = new Map(), draft: Draft
  try { files = readFolder(where.tree); draft = resolveFiles(files, site, machine) } catch (error) {
    if (!(error instanceof FilesFault)) throw error
    draft = { ...NOTHING, problems: [{ level: "error", file: error.file, line: null, what: `${error.file ? "this file" : "this folder"} ${error.message}`, fix: `${error.fix}.`, spec: null }] }
  }
  return { resolution: decide(where, draft, state, machine), draft, files, site, state, machine }
}

function decide(where: Where, draft: Draft, state: State, machine: Machine): Resolution {
  const { factory: asked, guarded, settings } = draft, approval = state.approval()
  const problems = [...state.problems, ...draft.problems]
  const asks = asked ? asksOf(guarded, known(approval, state.kept()?.factory ?? null, guarded)) : [], bad = (level: Problem["level"]): boolean => problems.some(problem => problem.level === level)
  const now: Resolution["state"] = !asked || bad("error") ? "broken" : bad("refused") ? "refused" : asks.length || !approval ? "waiting" : "ready"
  const values = guarded.map(({ key, project, value, floor }) => ({ key, project, value, floor }))
  return {
    state: now, factory: { id: state.id(), tree: where.tree }, asked: now === "broken" ? null : asked, inForce: now === "ready" ? asked : approval ? inForce(state.kept(), machine, asks) : null,
    settings: now === "broken" ? [] : settings.map(({ about, ...setting }) => ({ ...setting, waits: asks.some(ask => about.some(({ key, part }) => ask.key === key && waits(ask, setting, part))) })), asks: now === "broken" ? [] : asks, toApprove: now === "waiting" ? approvalDigest({ values, sources: asked!.sources, daychain: version }) : null, approval, problems,
  }
}

/** Whether a setting is in the part of a protected value that is different. */
function waits({ project, before, after }: Ask, setting: Pick<Setting, "project">, part: string[] | null): boolean {
  if (project !== null && setting.project !== null && project !== setting.project) return false
  const of = (whole: Value): Value => part!.reduce((value, name) => (Array.isArray(value) ? value.find(item => fields(item)["name"] === name) : fields(value)[name]) ?? null, whole)
  return part === null || before === null || same(before, after) || !same(of(before), of(after))
}

/** The last approved factory as a whole, with what the owner and this machine say today. Null when this machine no longer accepts it. */
function inForce(kept: Kept | null, { policy, choices, places }: Machine, asks: Ask[]): ResolvedFactory | null {
  if (!kept || policy === "broken") return null
  const { factory, base } = kept, required = policy?.required, ceilings = policy?.ceilings ?? {}
  if (required && !factory.sources.some(item => item.source === required.source && item.path === required.path && required.digests.includes(item.digest))) return null
  const waiting = new Set(asks.filter(ask => ask.origin.layer === "machine").map(ask => ask.key))
  const own = <T>(key: (typeof choices)[number]["key"], value: T): T => {
    const choice = choices.find(item => item.key === key), rule = base.rules.find(item => item.key === key)
    if (!choice || waiting.has(key)) return value
    return (rule && weaker(protections[key].stricter, choice.value, rule.value).length ? strictest(protections[key].stricter, [choice.value, rule.value]) : choice.value) as T
  }
  // A copy from before these were there has none of them.
  const { extendUsd = 2 } = factory.budgets as Partial<ResolvedFactory["budgets"]>, { extend = "auto" } = (factory.autonomy ?? {}) as Partial<ResolvedFactory["autonomy"]>
  const day = Math.min(own("budgets.dayUsd", base.dayUsd), ceilings.dayUsd ?? Infinity), slots = Math.min(base.slots, ceilings.slots ?? Infinity)
  const autonomy = Object.fromEntries(Object.entries(base.autonomy).map(([key, value]) => [key, key === "publish" ? value : own(`autonomy.${key as "plan"}`, value)])) as typeof base.autonomy
  return sealed({
    ...factory, connectors: factory.connectors ?? [], skills: factory.skills ?? { off: [] },
    budgets: { ...factory.budgets, extendUsd: own("budgets.extendUsd", base.extendUsd ?? extendUsd) }, autonomy: { extend: own("autonomy.extend", base.extend ?? extend) },
    projects: factory.projects.map((project, index) => {
      const { profile } = project, path = factory.tree === "inside" ? project.path : places.repositories[project.id] ?? null, computer = base.computers[index]!
      const limits = { ...profile.recipe.limits, memoryMb: Math.min(computer.memoryMb, (ceilings.memoryGb ?? Infinity) * 1024), cpus: Math.min(computer.cpus, ceilings.vcpus ?? Infinity) }
      return { ...project, publishing: project.publishing ?? "draft", path, profile: { ...profile, repo: path ?? "", budgets: { ...profile.budgets, dayUsd: share(day, base.engines) }, limits: { ...profile.limits, slots }, autonomy, recipe: { ...profile.recipe, limits } } }
    }),
  })
}

/**
 * What a change takes away from a connected service, or the service as a whole, is taken out of the yes too. Otherwise it could come back
 * months later without a question, through anybody who may write files, because the owner agreed to it once. Files that change in another
 * way, with git for example, leave the yes as it was: a branch without the service is no decision to end it.
 */
export function lessen({ resolution, draft, state }: Reading): void {
  const { approval } = resolution, before = approval?.values.find(item => item.key === "connectors"), now = draft.guarded.find(item => item.key === "connectors")?.value ?? []
  if (resolution.state !== "ready" || !before || same(before.value, now)) return
  const values = approval!.values.map(item => (item === before ? { ...item, value: now, floor: now } : item))
  state.keep("approval", { ...approval!, values, digest: approvalDigest({ ...approval!, values }) })
}

/** What apply() and the others leave behind: the approved copy, so that it stays in force whatever the files say next. */
export function remember({ resolution, draft, state }: Reading): void {
  if (resolution.state === "ready") state.keep("in-force", { factory: draft.factory!, base: draft.base! } satisfies Kept)
}
