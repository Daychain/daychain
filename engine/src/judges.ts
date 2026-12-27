// Who may judge whose work. By default a model never judges what it helped to
// make. A factory may say that it may, for example because there is only one
// model: then it judges in a session of its own that knows nothing of the first,
// another model is still preferred, and the record says that it judged itself.

import type { Attempt, ModelPick, Profile, Role } from "./contract"

/**
 * Whether two names mean the same model. Leans towards yes, because the callers use
 * it to keep a model from judging its own work: provider prefixes, dates and tags
 * are ignored, and a bare family name such as "opus" equals every model in it.
 */
export function sameModel(a: string, b: string): boolean {
  const left = nameParts(a), right = nameParts(b)
  if (!left.length || !right.length || left.join("-") === right.join("-")) return true
  const inside = (one: string[], other: string[]): boolean => one.length === 1 && !/\d/.test(one[0] ?? "") && other.includes(one[0] ?? "")
  return inside(left, right) || inside(right, left)
}

const nameParts = (name: string): string[] =>
  name.toLowerCase().trim().replace(/^.*\//, "").replace(/[[(:@].*$/, "").replace(/-?(?:20\d{6}|20\d\d-\d\d-\d\d|latest)$/, "").split(/[-_. ]+/).filter(Boolean)

/** The same model, wherever it comes from. When a program chooses its model itself, only the program says which one it is. */
export const alike = (a: ModelPick, b: ModelPick): boolean => (a.model && b.model ? sameModel(a.model, b.model) : a.harness === b.harness && (a.provider ?? null) === (b.provider ?? null))

export const pickName = ({ harness, model }: Pick<ModelPick, "harness" | "model">): string => model || `the usual model of ${harness}`
const names = (picks: ModelPick[]): string => [...new Set(picks.map(pickName))].join(", ")

/** Those of a list that did none of the work. */
export const independent = (judges: ModelPick[], authors: ModelPick[]): ModelPick[] => judges.filter(judge => !authors.some(author => alike(author, judge)))

const MAKERS: readonly Role[] = ["tester", "coder", "senior"]
/** Everybody who wrote a part of a task, accepted or not. A session that broke or was stopped left nothing behind. */
export const authorsOf = (attempts: Attempt[]): ModelPick[] => attempts.filter(attempt => MAKERS.includes(attempt.role) && attempt.outcome !== "infra" && attempt.outcome !== "stopped").flatMap(workedAs)

/**
 * Whoever was at work: the model that was asked for, and the one that answered when its provider named another. What is known only
 * from a provider is no proof, so it can make somebody an author and never free them of being one.
 */
export const workedAs = ({ pick, answered }: Pick<Attempt, "pick" | "answered">): ModelPick[] => (answered && !(pick.model && sameModel(pick.model, answered)) ? [pick, { ...pick, model: answered }] : [pick])

type Who = Pick<Profile, "roles" | "judges">

/** Whether somebody is left to judge a task when this model works on it as well. `authors` are those who already did. */
export function leavesJudge({ roles, judges }: Who, role: "tester" | "coder" | "senior", pick: ModelPick, authors: ModelPick[], sensitive: boolean): boolean {
  if (judges === "same-model") return true
  const judged = (makers: ModelPick[]): boolean => independent(roles.reviewer, makers).length > 0 && (!sensitive || independent(roles.signer, makers).length > 0)
  return role === "tester" ? roles.coder.some(coder => judged([...authors, pick, coder])) : judged([...authors, pick])
}

/** The stronger planners that may join in, so that a reviewer remains who wrote no part of what a goal has to do. */
export const plannersWith = ({ roles, judges }: Who, first: ModelPick): ModelPick[] =>
  roles.planner.slice(roles.planner.findIndex(pick => alike(pick, first)) + 1).reduce((team, pick) => (judges === "same-model" || independent(roles.reviewer, [...team, pick]).length ? [...team, pick] : team), [first])

/** The roles without the models whose work nobody would be left to judge. A list that would be empty stays as it is: the start says what is wrong with it. */
export function judgeable(profile: Profile): Profile["roles"] {
  const { roles, judges } = profile, sensitive = profile.paths.sensitive.length > 0
  if (judges === "same-model") return roles
  const keep = (picks: ModelPick[], good: (pick: ModelPick) => boolean): ModelPick[] => { const left = picks.filter(good); return left.length ? left : picks }
  const tester = keep(roles.tester, pick => leavesJudge(profile, "tester", pick, [], sensitive))
  const coder = keep(roles.coder, pick => tester.some(first => leavesJudge(profile, "coder", pick, [first], sensitive)))
  // Without a senior the work goes to a rescuer, so this list may really become empty.
  const senior = roles.senior.filter(pick => tester.some(first => coder.some(second => leavesJudge(profile, "senior", pick, [first, second], sensitive))))
  return { ...roles, planner: keep(roles.planner, pick => independent(roles.reviewer, [pick]).length > 0), tester, coder, senior }
}

/** What has no answer in this choice of models, in plain sentences. Empty when a goal can go all the way. `never` says why a program can never run a model. */
export function choiceFaults(profile: Profile, never: (pick: ModelPick) => string | null = () => null): string[] {
  const { roles, judges } = profile, sensitive = profile.paths.sensitive.length > 0, faults: string[] = []
  const needed: Role[] = ["planner", "tester", "coder", "reviewer", "user_tester", "rescuer", ...(sensitive ? ["signer" as const] : [])]
  const able = Object.fromEntries(Object.entries(roles).map(([role, picks]) => [role, picks.filter(pick => never(pick) === null)])) as Profile["roles"]
  for (const role of needed) if (!able[role].length) faults.push(`roles.${role}: ${[...new Set(roles[role].map(never))].join(" ") || "no model is set."}`)
  if (faults.length || judges === "same-model") return faults
  const who = { roles: able, judges }, advice = 'set judges to "same-model": then it judges in a session of its own, and the record says so.'
  const mayReview = able.planner.some(pick => independent(able.reviewer, [pick]).length > 0) && able.tester.some(pick => leavesJudge(who, "tester", pick, [], false))
  if (!mayReview) faults.push(`roles.reviewer: ${names(able.reviewer)} would have to judge its own work, and here a model may not do that. Name a reviewer that neither plans nor writes tests or code, or ${advice}`)
  else if (sensitive && !able.tester.some(pick => leavesJudge(who, "tester", pick, [], true))) faults.push(`roles.signer: ${names(able.signer)} would have to sign off its own work on sensitive paths, and here a model may not do that. Name a signer that writes neither tests nor code, or ${advice}`)
  return faults
}

/** Who judged a finished task although it also worked on it, in plain words, or null when somebody else did. */
export function judgedItself(attempts: Attempt[]): string | null {
  const authors = authorsOf(attempts), made = attempts.findLastIndex(({ role, outcome }) => (role === "coder" || role === "senior") && outcome === "accepted")
  const judges = (["reviewer", "signer"] as const).map(role => attempts.slice(made + 1).findLast(attempt => attempt.role === role && attempt.outcome === "accepted")).filter(attempt => attempt !== undefined).flatMap(workedAs)
  const same = judges.filter(judge => authors.some(author => alike(author, judge)))
  return same.length ? `${names(same)}, which also did the work, in a session of its own` : null
}
