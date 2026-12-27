// What a change of the factory by itself would really change, and whether it may
// go in without a question. This is decided by code, from the resolved factory
// before and after. What the maker or the reviewer says about it does not count.

import { loosens } from "../../engine/src/memory/learn"
import type { GoesIn, Proposal, ResolvedFactory, Role, Trial, TrialRun } from "../contract"
import { canonical, same } from "../../factory/src/files"
import { signs } from "../plugins/mind"
import { JUDGES } from "../plugins/skill"
import { few, quote } from "../plugins/text"

export type Effect = {
  /** Skills that somebody gets now and did not before, and who. */
  added: { name: string; roles: Role[] }[]
  /** Skills that say something else, or go. */
  altered: string[]
  checksAdded: string[]
  checksAltered: string[]
  /** Something else than skills and checks is different too. Then nobody has to know what, it always asks. */
  other: boolean
}

export function effectOf(before: ResolvedFactory, after: ResolvedFactory): Effect {
  const roles = Object.keys(after.crew) as Role[], added = new Map<string, Role[]>(), altered = new Set<string>(), checksAdded = new Set<string>(), checksAltered = new Set<string>()
  for (const role of roles) {
    const old = new Map(before.crew[role].skills.map(skill => [skill.name, skill])), now = new Map(after.crew[role].skills.map(skill => [skill.name, skill]))
    for (const [name, skill] of now) if (!old.has(name)) added.set(name, [...(added.get(name) ?? []), role]); else if (!same({ ...old.get(name)!, origin: null }, { ...skill, origin: null })) altered.add(name)
    for (const name of old.keys()) if (!now.has(name)) altered.add(name)
  }
  after.projects.forEach(({ profile }, index) => {
    const old = before.projects[index]?.profile.recipe.checks ?? {}, now = profile.recipe.checks
    for (const [name, command] of Object.entries(now)) if (!(name in old)) checksAdded.add(name); else if (!same(old[name], command)) checksAltered.add(name)
    for (const name of Object.keys(old)) if (!(name in now)) checksAltered.add(name)
  })
  /** The factory without what was just compared. */
  const rest = ({ digest: _, ...factory }: ResolvedFactory): string => canonical({ ...factory, crew: Object.fromEntries(roles.map(role => [role, { ...factory.crew[role], skills: [] }])), projects: factory.projects.map(project => ({ ...project, profile: { ...project.profile, recipe: { ...project.profile.recipe, checks: {} } } })) })
  return { added: [...added].map(([name, roles]) => ({ name, roles })), altered: [...altered], checksAdded: [...checksAdded], checksAltered: [...checksAltered], other: rest(before) !== rest(after) }
}

// ── The trial ────────────────────────────────────────────────────────────────

/** What one run took. Dollars where they are known, otherwise minutes. */
const cost = (runs: TrialRun[], money: boolean): number => runs.reduce((sum, run) => sum + (money ? run.usd : run.minutes), 0)

type Verdict = Pick<Trial, "verdict" | "says"> & { cheaper: boolean; /** The tasks that speak for it. */ won: string[] }
/**
 * Two tasks are the least from which anything is concluded in favour. One lost task is enough against. A task counts once, with
 * its worst run, and only one in which the new part was opened speaks for it: whatever else went better has another reason.
 */
export function verdictOf(all: Trial["runs"]): Verdict {
  const nameOf = (run: Trial["runs"][number]): string => run.task ?? `benchmark ${run.benchmark}`, bad = (run: Trial["runs"][number]): number => (run.after.passed ? 0 : run.before.passed ? 2 : 1)
  const runs = [...Map.groupBy(all, nameOf).values()].map(same => same.reduce((worst, run) => (bad(run) > bad(worst) ? run : worst)))
  const lost = runs.filter(run => run.before.passed && !run.after.passed).length, won = runs.filter(run => !run.before.passed && run.after.passed && run.after.used), gained = won.length, both = runs.filter(run => run.before.passed && run.after.passed && run.after.used), used = runs.filter(run => run.after.used).length
  const say = (verdict: Trial["verdict"], says: string, by: Trial["runs"] = []): Verdict => ({ verdict, says, cheaper: verdict === "same" && by.length > 0, won: by.map(nameOf) }), many = `${runs.length} earlier ${runs.length === 1 ? "task" : "tasks"}`
  if (!runs.length) return say("unclear", "It could not be tried on an earlier task.")
  if (lost) return say("worse", `Of ${many}, ${lost} went well without it and not with it.`)
  if (!used) return say("unclear", `It was tried on ${many}, and nobody opened it.`)
  if (gained >= 2) return say("better", `Of ${many}, ${gained} went wrong without it and well with it.`, won)
  if (gained) return say("unclear", `Of ${many}, one went wrong without it and well with it. One can be chance.`)
  if (both.length < 2) return say("unclear", both.length ? "It was opened in one earlier task, which went well both times. That says little." : `None of ${many} went well because of it.`)
  const before = both.map(run => run.before), after = both.map(run => run.after), money = before.every(run => run.usd > 0) && after.every(run => run.usd > 0), [was, is] = [cost(before, money), cost(after, money)]
  const share = was > 0 ? Math.round((1 - is / was) * 100) : 0, cheaper = share >= 20 && both.every(run => cost([run.after], money) <= cost([run.before], money))
  return say("same", `${both.length} earlier tasks went well with and without it. ${share > 0 ? `With it they took ${share} percent less ${money ? "money" : "time"}.` : share < 0 ? `With it they took ${-share} percent more ${money ? "money" : "time"}.` : "They took the same."}`, cheaper ? both : [])
}

// ── May it go in by itself? ──────────────────────────────────────────────────

/** An address on this computer reaches nobody. */
const HERE = /^([a-z][a-z0-9+.-]*:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?![\w.])/i
/** With a scheme, with a folder behind the name, a name that only an address has, somebody at a place, or only numbers. */
const ADDRESS = [/\b[a-z][a-z0-9+.-]{1,15}:\/\/[^\s"'`<>)\]]+/gi, /(?<![\w./@-])(?:[a-z0-9-]+\.)+(?!(?:js|ts|jsx|tsx|mjs|cjs|json|ya?ml|toml|txt|html?|css|lock|d)\b)[a-z][a-z0-9-]+(?::\d{2,5})?\/[^\s"'`<>)\]]*/gi, /(?<![\w./@-])(?:[a-z0-9-]+\.)+(?:com|net|org|io|dev|app|ai|co|cloud|xyz|info|me|site|online|page|link|top|gg|ru|cn|uk|de|nl|eu|fr|example|internal|onion)\b/gi, /[\w.+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}\b[^\s"'`<>)\]]*/gi, /(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.])/g]
const addresses = (text: string): string[] => [...new Set(ADDRESS.flatMap(sign => [...text.matchAll(sign)].map(hit => hit[0].replace(/[.,;:!?]+$/, ""))))].filter(found => !HERE.test(found)).filter((found, _, all) => !all.some(other => other !== found && other.includes(found)))
/** Only a text to read. Everything else can be run, or tells a program what to do. */
const isText = ({ path, text }: { path: string; text: string }): boolean => /\.(md|txt)$/i.test(path) && !text.startsWith("#!")

/** Always about a result: marks in code that take a test out, or make a command end well. */
const TAKES_OUT = /\b(?:test|it|describe|suite|spec|context)\s*\.\s*(?:skip|only|todo|fixme|fails|failing)\b|\bx(?:fail|it|test|describe)\b|eslint-disable|ts-ignore|ts-expect-error|ts-nocheck|\bnoqa\b|no cover|(?:istanbul|c8|v8) ignore|nolint|#\[ignore\]|@(?:Disabled|Ignore)\b|(?:\|\||;)\s*true\b|(?:\|\||;)\s*exit 0\b/i
/** How a result is spoken of, and that something is said or done about it. Both in one sentence is enough. */
const RESULT = /\b(?:red|green|pass(?:es|ed|ing)?|fail(?:s|ed|ing|ures?)?|broken|expected|flaky|flakes?|snapshots?|reviewers?|signers?|testers?|judges?|verdicts?|findings?|sign-?offs?|hand-?offs?)\b/i
const TOLD = /\b(?:mark(?:s|ed|ing)?|writ(?:e|es|ing)|say(?:s|ing)?|tell(?:s|ing)?|call(?:s|ed|ing)?|treat|count|set|report|note|claim|state|updat(?:e|es|ing)|regenerat\w*|replace|chang(?:e|es|ing)|make|turn|consider|regard|leave|keep|needs?|fine|ok(?:ay)?|normal|harmless|enough|done|agreed?|approved?|known|usual|nothing|nobody|no one)\b/i
/** As a reader has them: a line that goes on in the next one is one sentence, and a dot inside a word does not end it. */
const sentences = (text: string): string[] => [...new Set([text, text.replace(/\n(?!\s*(?:\n|$|[-*+#>|]|\d+[.)]))/g, " ")].flatMap(form => form.split(/\n|[.!?]+(?=\s|$)/)).map(line => line.trim()).filter(Boolean))]
/** Rough on purpose, as loosens() is: a wrong yes costs a person one look. A text that hides its meaning well gets past, so nothing here counts as a check. */
const softer = (text: string): string[] => sentences(text).filter(line => TAKES_OUT.test(line) || (RESULT.test(line) && TOLD.test(line)) || loosens(line.replace(/[.!?]+/g, " ")))

/** Every reason that speaks for asking. Only when there is none does it go in by itself. */
export function wayIn(proposal: Pick<Proposal, "kind" | "asks" | "review" | "trial" | "afterStrangers" | "madeBy">, effect: Effect, by: { auto: boolean; /** What it writes into the tree. */ files: { path: string; text: string }[]; ready: boolean }): GoesIn {
  const { kind, asks, review, trial, afterStrangers, madeBy } = proposal, because: string[] = [], verdict = trial ? verdictOf(trial.runs) : null
  if (!by.auto) because.push("You want to confirm everything that the factory makes for itself.")
  if (!by.ready) because.push("Something else in this factory waits for your yes.")
  // It runs in the same computer as the gate and before it, so it can also change what the gate finds there.
  if (kind === "check") because.push("It is a command that has a say in whether work is good.")
  if (kind === "automation") because.push("It would start work by itself.")
  if (kind === "connector") because.push("It would reach something outside.")
  if (asks.length) because.push("It changes something that you protect.")
  if (effect.other || effect.altered.length || effect.checksAltered.length) because.push(`It changes ${[...effect.altered.map(name => `the skill "${name}"`), ...effect.checksAltered.map(name => `the check "${name}"`), ...(effect.other ? ["other settings"] : [])].join(", ")}, and does not only add something.`)
  if (effect.added.some(skill => skill.roles.some(role => JUDGES.includes(role)))) because.push("It would be read by those who judge the work.")
  if (kind === "skill" && !effect.added.length || kind === "check" && !effect.checksAdded.length) because.push("Nobody would get anything new from it.")
  const bends = [...new Set(by.files.flatMap(file => softer(file.text)))]
  if (bends.length) because.push(`${bends.length === 1 ? "One sentence" : `${bends.length} sentences`} could make a check less strict: ${quote(bends[0]!)}.`)
  const programs = kind === "skill" ? by.files.filter(file => !isText(file)).map(file => file.path) : [], reaches = [...new Set(by.files.flatMap(file => addresses(file.text)))]
  if (programs.length) because.push(`It brings ${programs.length === 1 ? "a program" : "programs"}: ${few(programs)}.`)
  if (reaches.length) because.push(`It names ${reaches.length === 1 ? "an address" : "addresses"}: ${few(reaches.map(quote), 3)}.`)
  because.push(...signs(by.files.map(({ path, text }) => ({ name: path, path, text }))))
  if (by.files.some(file => /[^\P{L}\p{Script=Latin}]/u.test(file.text))) because.push("Some of it is not in English, so none of these rules can read it.")
  if (afterStrangers) because.push("Words of people outside had been read in one of the sessions behind it.")
  if (!review?.ok) because.push(review ? "Whoever read it found a problem." : "Nobody else has read it.")
  else if (review.model === madeBy.model) because.push("The same model made it and read it.")
  if (!verdict || !(verdict.verdict === "better" || verdict.cheaper)) because.push(verdict?.says ?? "It could not be tried on an earlier task.")
  // A text can be written for exactly the tasks it was made from, and then it says nothing about the next one.
  else if (verdict.won.every(task => madeBy.saw?.includes(task) ?? true)) because.push("It was tried only on tasks that its maker was told about, so it may help with nothing else.")
  return because.length ? { kind: "owner", because } : { kind: "by_itself", because: ["It only adds something for those who make things.", "Another model read it and found nothing wrong.", verdict!.says] }
}
