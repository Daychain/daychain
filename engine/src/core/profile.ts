// Checks what a project's engine is started with. The factory puts it together
// from its approved files and passes it through here, so anything that is not
// understood is an error, and every value that nobody chose gets its default.

import type { Checkpoint, ModelFacts, ModelPick, Price, Profile, Provider, Recipe, Role } from "../contract"
import { secretsIn } from "../secrets"
import { pathFault } from "./globs"
import { ROLES } from "./rules"

/** Agents may never change what decides about agents. */
const ALWAYS_LOCKED = ".daychain/**"
/** A name that no program takes for one of its options. */
const PLAIN = /^[A-Za-z0-9][\w.:/@+[\]-]{0,127}$/, MODEL = /^[A-Za-z0-9@_~][\w.:/@+~=,()[\]-]{0,199}$/, PROVIDER = /^[a-z0-9][a-z0-9-]{0,63}$/, KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
/** How long models without a known price may work in a day when nobody said it. */
const DAY_MINUTES = 480
const CHECKPOINTS: Checkpoint[] = ["intake", "plan", "change", "merge", "publish", "lesson"]

export class ProfileError extends Error {
  constructor(readonly problems: string[]) { super(`The project profile cannot be used:\n${problems.map(problem => `- ${problem}`).join("\n")}`) }
}

/** Throws a ProfileError that lists every problem at once. */
export function parseProfile(text: string, repo: string, recipe: Recipe): Profile {
  let value: unknown
  try { value = Bun.YAML.parse(text) } catch (error) { throw new ProfileError([`It is not valid YAML: ${(error as Error).message}`]) }
  const problems: string[] = []
  const report = (where: string, what: string): void => { problems.push(`${where} ${what}`) }

  const fields = (input: unknown, where: string, known: readonly string[]): Record<string, unknown> => {
    if (input === undefined) return {}
    if (typeof input !== "object" || input === null || Array.isArray(input)) { report(where, "must be a set of named values."); return {} }
    for (const key of Object.keys(input)) if (!known.includes(key)) report(where, `has an unknown setting "${key}". Known settings: ${known.join(", ")}.`)
    return input as Record<string, unknown>
  }
  const amounts = <K extends string>(input: unknown, where: string, rules: Record<K, [standard: number, low: number, high: number, whole: boolean]>): Record<K, number> => {
    const given = fields(input, where, Object.keys(rules)), result = {} as Record<K, number>
    for (const [key, [standard, low, high, whole]] of Object.entries(rules) as [K, [number, number, number, boolean]][]) {
      const amount = given[key] ?? standard
      if (typeof amount !== "number" || !(amount >= low && amount <= high) || (whole && !Number.isInteger(amount))) report(`${where}.${key}`, `must be a ${whole ? "whole " : ""}number from ${low} to ${high}.`)
      result[key] = amount as number
    }
    return result
  }
  const globs = (input: unknown, where: string): string[] => {
    if (input === undefined) return []
    if (!Array.isArray(input)) { report(where, "must be a list of paths."); return [] }
    return input.filter((path): path is string => {
      const fault = typeof path === "string" ? pathFault(path) : "must be text"
      if (fault) report(`${where}: ${JSON.stringify(path)}`, `${fault}.`)
      return !fault
    })
  }
  const picks = (input: unknown, where: string): ModelPick[] => {
    if (!Array.isArray(input) || !input.length) { report(where, "must list at least one model, cheapest first."); return [] }
    return input.map((item, index) => {
      // What nobody chose stays open: the program knows its usual model, and not every model knows the same words for its effort.
      const at = `${where}[${index}]`, pick = fields(item ?? null, at, ["harness", "provider", "model", "effort"]), { harness, model = "", effort = "", provider = null } = pick
      if (typeof harness !== "string" || !PLAIN.test(harness)) report(`${at}.harness`, "must be a plain name.")
      if (typeof model !== "string" || (model !== "" && !MODEL.test(model))) report(`${at}.model`, "must be a plain name.")
      if (typeof effort !== "string" || (effort !== "" && !PLAIN.test(effort))) report(`${at}.effort`, "must be a plain name.")
      if (provider !== null && (typeof provider !== "string" || !Object.hasOwn(providers, provider))) report(`${at}.provider`, `must name one of the providers: ${Object.keys(providers).join(", ") || "there are none yet"}.`)
      else if (provider !== null && model === "") report(`${at}.model`, `must say which model of ${provider} it is.`)
      return { harness, model, effort, ...(provider === null ? {} : { provider }) } as ModelPick
    })
  }
  /** Each entry of a set with names that people choose. */
  const named = <T>(input: unknown, where: string, name: RegExp, read: (item: unknown, at: string) => T): Record<string, T> => {
    if (input === undefined) return {}
    if (typeof input !== "object" || input === null || Array.isArray(input)) { report(where, "must be a set of named values."); return {} }
    return Object.fromEntries(Object.entries(input).map(([key, item]) => {
      if (!name.test(key)) report(`${where}: ${JSON.stringify(key.slice(0, 80))}`, "is not a plain name.")
      return [key, read(item, `${where}.${key}`)]
    }))
  }
  const whole = (value: unknown, at: string, low: number, high: number): void => { if (value !== undefined && !(Number.isInteger(value) && (value as number) >= low && (value as number) <= high)) report(at, `must be a whole number from ${low} to ${high}.`) }
  const flag = (value: unknown, at: string): void => { if (value !== undefined && typeof value !== "boolean") report(at, "must be true or false.") }
  const provider = (item: unknown, at: string): Provider => {
    const given = fields(item ?? null, at, ["speaks", "url", "key", "local", "slots"]), { speaks, url, key, local, slots } = given
    if (speaks !== "openai" && speaks !== "anthropic") report(`${at}.speaks`, 'must be "openai" or "anthropic", whichever its address understands.')
    if (!isAddress(url)) report(`${at}.url`, "must be an http or https address without a name, a password or a question mark in it.")
    // Never quoted: what stands here by mistake may be the key itself.
    if (key !== undefined && key !== null && (typeof key !== "string" || !KEY.test(key) || secretsIn(key).length)) report(`${at}.key`, "must be the name of a key, such as MY_PROVIDER_KEY, and never the key.")
    flag(local, `${at}.local`)
    whole(slots, `${at}.slots`, 1, 64)
    return given as Provider
  }
  const facts = (item: unknown, at: string): ModelFacts => {
    const given = fields(item ?? null, at, ["contextTokens", "outputTokens", "pictures", "price"])
    whole(given.contextTokens, `${at}.contextTokens`, 1_000, 100_000_000)
    whole(given.outputTokens, `${at}.outputTokens`, 1, 100_000_000)
    flag(given.pictures, `${at}.pictures`)
    if (given.price === undefined) return given as ModelFacts
    const price = fields(given.price, `${at}.price`, ["fresh", "cached", "output"])
    for (const part of ["fresh", "cached", "output"]) if (typeof price[part] !== "number" || !(price[part] >= 0 && price[part] <= 1e6)) report(`${at}.price.${part}`, "must be dollars per million tokens, zero or more.")
    return { ...given, price: price as Price } as ModelFacts
  }

  if (value === null || value === undefined) value = {}
  const top = fields(value, "The profile", ["name", "branch", "gate", "paths", "roles", "judges", "providers", "models", "budgets", "limits", "autonomy", "routing"])
  const providers = named(top.providers, "providers", PROVIDER, provider), models = named(top.models, "models", MODEL, facts)
  const judges = top.judges ?? "other-model"
  if (judges !== "other-model" && judges !== "same-model") report("judges", 'must be "other-model" or "same-model".')

  const name = top.name
  if (typeof name !== "string" || !name.trim() || name.length > 80 || /[\u0000-\u001f]/.test(name)) report("name", "must be a short name for the project.")
  const branch = top.branch ?? "agents"
  if (typeof branch !== "string" || !isBranch(branch)) report("branch", "must be a branch name, for example agents.")
  const checks = Object.keys(recipe.checks), gate = top.gate ?? (checks.length === 1 ? checks[0] : undefined)
  if (typeof gate !== "string" || !checks.includes(gate)) report("gate", checks.length ? `must name the check that a merge has to pass: ${checks.join(", ")}.` : "needs a check. Add one to the checks of its runner.")

  const paths = fields(top.paths, "paths", ["sensitive", "locked", "shared", "promises"])
  const locked = globs(paths.locked, "paths.locked")

  const given = fields(top.roles, "roles", ["default", ...ROLES]), standard = given.default === undefined ? null : picks(given.default, "roles.default")
  const roles = {} as Record<Role, ModelPick[]>, without: Role[] = []
  for (const role of ROLES) {
    if (given[role] !== undefined) roles[role] = picks(given[role], `roles.${role}`)
    // Without a senior of its own, refused work simply stays with the coders.
    else if (standard || role === "senior") roles[role] = role === "senior" ? [] : standard!
    else without.push(role)
  }
  if (without.length) report("roles", `has no model for ${without.join(", ")}. Add roles.default to cover every role that is not listed.`)

  // Null is a choice here, so it cannot go through the numbers below.
  const { dayMinutes = DAY_MINUTES, ...dollars } = fields(top.budgets, "budgets", ["dayUsd", "taskUsd", "attemptMinutes", "attemptTurns", "dayMinutes"])
  if (dayMinutes !== null && !(typeof dayMinutes === "number" && dayMinutes >= 0 && dayMinutes <= 100_000)) report("budgets.dayMinutes", "must be a number from 0 to 100000, or null for no limit.")
  const budgets = amounts(dollars, "budgets", { dayUsd: [20, 0, 100_000, false], taskUsd: [2, 0.05, 10_000, false], attemptMinutes: [30, 1, 1440, true], attemptTurns: [80, 1, 2000, true] })
  const limits = amounts(top.limits, "limits", { slots: [2, 1, 64, true], attemptsPerModel: [3, 1, 20, true], fixRounds: [3, 0, 20, true], rescueRounds: [2, 0, 20, true], scopeGrowth: [0.5, 0, 10, false], diffLines: [800, 1, 100_000, true] })
  const routing = amounts(top.routing, "routing", { threshold: [0.7, 0, 1, false], minSamples: [20, 1, 10_000, true], explore: [0.1, 0, 1, false] })

  // A person decides what is built and what leaves the factory. Merging into the factory's own branch, after the checks, the review
  // and a signer of another model, is engineering, and a lesson only changes the factory's own notes and can be taken back.
  const modes = fields(top.autonomy, "autonomy", CHECKPOINTS), autonomy: Profile["autonomy"] = { intake: "ask", plan: "ask", change: "auto", merge: "auto", publish: "ask", lesson: "auto" }
  for (const checkpoint of CHECKPOINTS) {
    const mode = modes[checkpoint] ?? autonomy[checkpoint]
    if (mode === "ask" || mode === "auto") autonomy[checkpoint] = mode
    else report(`autonomy.${checkpoint}`, 'must be "ask" or "auto".')
  }

  const profile: Profile = {
    name: name as string, repo, branch: branch as string, recipe, gate: gate as string,
    paths: { sensitive: globs(paths.sensitive, "paths.sensitive"), locked: [...new Set([ALWAYS_LOCKED, ...locked])], shared: globs(paths.shared, "paths.shared"), promises: globs(paths.promises, "paths.promises") },
    roles, judges: judges as Profile["judges"], providers, models, budgets: { ...budgets, dayMinutes: dayMinutes as number | null }, limits, autonomy, routing,
  }
  if (problems.length) throw new ProfileError(problems)
  return profile
}

/** What a program appends a path to and sends a key to. */
function isAddress(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 500 || !URL.canParse(url) || /[\s?#]/.test(url)) return false
  const { protocol, username, password } = new URL(url)
  return (protocol === "https:" || protocol === "http:") && !username && !password
}

/** The parts of git's own rules that matter here. A name can never look like an option or a path trick. */
const isBranch = (name: string): boolean =>
  /^[A-Za-z0-9_][A-Za-z0-9._/-]{0,199}$/.test(name) && !/\.\.|\/\/|\/$|\.$|\/\.|\.lock(\/|$)/.test(name) && name !== "HEAD"
