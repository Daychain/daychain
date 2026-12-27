// A goal becomes a validation contract: observable behaviours with stable ids,
// agreed and frozen before the first task exists. One model writes it, fixed
// rules check it, and a different model says how each behaviour would be tested.

import type { ActionResult, Principal, Assertion, Contract, Id, Millis, ModelPick, Profile, Recipe, Told } from "../contract"
import { independent, pickName } from "../judges"
import { askFor, bool, bullets, fencedTo, list, newTrail, oneOf, orNull, pickAt, shape, shareOf, text, type Decode, type Models, type Trail } from "./parse"
import { ASSUMED, type NewDecision } from "../core/flow"
import { contractDigest } from "../core/rules"
import { sentences, sha256 } from "../text"
import { type Lack, lackLines, lacks, lacksOn, means, proofs, why as whyNot } from "../validate/means"
import { DATA_RULE, isOrder, once, similarity, unquoted, vagueWords, words } from "./text"
import { aidsIn, givenFaults, titleFaults, wishedIn } from "./given"

export const ASSERTIONS = { min: 4, max: 40 }
const ID = /^VAL-[A-Z][A-Z0-9]{1,15}-\d{3}$/
const FIX_ROUNDS = 2, CHECK_ROUNDS = 3

/** Two sentences for the owner that share this much say the same. */
const SAME_WORDS = 0.55

type Surface = Assertion["surface"]
type Kind = Assertion["requires"][number]

/** Only a page is meant. The words are fine where the product itself has tabs or windows. */
const SECOND_WINDOW = /\b(?:new|another|second|other|different|separate) (?:browser )?(?:tab|window)\b|\bclos(?:e|es|ing) (?:the |that |this )?(?:browser )?(?:tab|window)\b/i
/** What else may be asked for. Only a product that runs by itself keeps a log. */
const beside = (surface: Surface, surfaces: Surface[]): Kind[] => proofs[surface].also.filter(kind => kind !== "log" || surfaces.includes("http"))
const KINDS = ["screenshot", "video", "trace", "network", "command", "http", "log", "mail"] as const

/** A product with a port can be used over HTTP and in a browser. A command line is always there, and so are the project's own tests; a desktop only when the computer has one. */
export function surfacesOf(recipe: Recipe, desktop: boolean): Surface[] {
  const served: Surface[] = recipe.services.some(service => service.port !== null) ? ["web", "http"] : []
  return [...served, "cli", ...(desktop ? ["desktop" as const] : []), "check"]
}

// ── Rules ────────────────────────────────────────────────────────────────────

/** `id` is null when the fault belongs to the whole contract. */
export type Fault = { id: Id | null; what: string }
export const faultLine = (fault: Fault): string => (fault.id ? `${fault.id}: ${fault.what}` : fault.what)

const SOURCE_FILE = /\b[\w-]+\.(?:tsx?|jsx?|mjs|cjs|py|rs|go|java|kt|rb|php|c|cc|cpp|h|hpp|cs|swift|s?css|sql|vue|svelte|toml|lock)\b/i
const ANY_FILE = /\b[\w-]+\.(?:json|ya?ml|html?|txt|log|csv|md|xml|db|sqlite)\b/i
const SOURCE_PATH = /(?:^|\s)\.?\/?(?:src|lib|app|tests?|dist|node_modules|packages)\/[\w./-]+/i
/** Words that are also ordinary language, such as "react" or "components", only count in the spelling programmers use, or not at all. */
const INTERNAL = /\b(?:databases?|localstorage|sessionstorage|indexeddb|usestate|callbacks?|middleware|source code|unit tests?|code path|singleton|mutex|in[- ]memory|refactor\w*|css class(?:es)?|data-testid|event handlers?|stack frames?)\b|\b\w+\(\)/i
const INTERNAL_NAME = /\b(?:React|Redux|SQL|ORM|DOM)\b/

/** Points that one and the same try would show, by their first ids. They are one, and whoever agrees to them would read the same twice. */
export function sameTry(assertions: Pick<Assertion, "id" | "surface" | "behaviour" | "given">[]): [Id, Id][] {
  const first = new Map<string, Id>()
  return assertions.flatMap(({ id, surface, behaviour, given }): [Id, Id][] => {
    const steps = words(sentences(behaviour).slice(0, -1).join(" "))
    if (steps.length < 6) return []
    const key = `${surface} ${steps.join(" ")} ${JSON.stringify(given ?? {})}`, other = first.get(key)
    if (other) return [[other, id]]
    first.set(key, id)
    return []
  })
}
/** About how it reads, and nothing that makes it wrong. */
const wording = (assertions: Assertion[]): string[] => [
  ...assertions.filter(({ title }) => isOrder(title)).map(({ id, title }) => `${id}: the title "${title}" is an order to whoever builds it; say what is true for somebody afterwards`),
  ...sameTry(assertions).map(([a, b]) => `${a} and ${b} begin with the same steps, so one try shows both; make them one assertion that says everything that is then seen`),
]

/** Everything a fixed rule can say about a contract. Empty means it may be shown to the checking model. */
/** `wished` is everything the owner said and what the product already is: only that may ask for a thing that looks like an aid for trying. */
export function lintContract(assertions: Assertion[], surfaces: Surface[], wished: string, settled: ReadonlySet<Id> = new Set()): Fault[] {
  const faults: Fault[] = []
  const who = [...new Set(assertions.map(a => (a.who ?? "").toLowerCase()))]
  if (who.length > 4) faults.push({ id: null, what: `${who.length} different "who"; use at most 4, for example ${who.slice(0, 4).join(", ")}` })
  if (assertions.length < ASSERTIONS.min) faults.push({ id: null, what: `only ${assertions.length} assertions; a goal needs at least ${ASSERTIONS.min}` })
  if (assertions.length > ASSERTIONS.max) faults.push({ id: null, what: `${assertions.length} assertions; at most ${ASSERTIONS.max}, so remove some or join those that belong together` })
  const ids = new Set<string>(), titles = new Map<string, string>(), behaviours = new Map<string, string>()
  for (const assertion of assertions) {
    const { id, title, behaviour, surface, requires } = assertion
    const add = (what: string): void => { faults.push({ id, what }) }
    if (!ID.test(id)) add("the id must look like VAL-LIST-001: VAL, one area in capitals, three digits")
    if (ids.has(id)) add("this id is used twice")
    ids.add(id)

    const prose = `${title} ${behaviour}`
    const other = behaviour.match(/\bVAL-[A-Z][A-Z0-9-]*/g)?.find(name => name !== id)
    if (other) add(`mentions ${other}; whoever tries it reads this one alone, so say what the person does to get there`)
    for (const word of vagueWords(prose)) add(`"${word}" cannot be checked; say what is seen instead`)
    const file = prose.match(SOURCE_FILE)?.[0] ?? prose.match(SOURCE_PATH)?.[0]?.trim() ?? (surface === "cli" || surface === "check" ? undefined : prose.match(ANY_FILE)?.[0])
    if (file) add(`names the file "${file}"; describe what a person sees`)
    const internal = (unquoted(prose).match(INTERNAL) ?? unquoted(prose).match(INTERNAL_NAME))?.[0]
    if (internal) add(`"${internal}" is about how it is built; describe what a person sees`)

    if (!settled.has(id)) for (const fault of [...titleFaults(title, assertion.who), ...givenFaults(assertion)]) add(fault)
    for (const aid of aidsIn(wishedIn([title, behaviour, ...(assertion.given?.before ?? [])]), wished)) add(`"${aid}" sounds like something the product has only so that it can be tried, and the goal does not ask for it. The world is made ready around the product: say under "given" what is needed, or use what the product already does for its people`)
    const second = surface === "web" ? unquoted(behaviour).match(SECOND_WINDOW)?.[0] : undefined
    if (second) add(`"${second}" cannot be done; a visitor has one page; somebody else is a second visitor under "given", and coming back means closing the browser and opening it again`)

    // Word order matters: "A above B" and "B above A" are different behaviours.
    for (const [seen, value, name] of [[titles, title, "title"], [behaviours, behaviour, "behaviour"]] as const) {
      const key = `${surface} ${words(value).join(" ")}`, first = seen.get(key)
      if (first) add(`has the same ${name} as ${first}`)
      else seen.set(key, id)
    }

    if (!surfaces.includes(surface)) add(`the surface "${surface}" cannot be reached for this product; use ${surfaces.join(" or ")}`)
    const { proves } = proofs[surface], also = beside(surface, surfaces)
    const misfits = requires.filter(kind => !proves.includes(kind) && !also.includes(kind))
    if (misfits.length) add(`${misfits.join(" and ")} cannot be recorded on the ${surface} surface; choose from ${[...proves, ...also].join(", ")}`)
    if (!requires.some(kind => proves.includes(kind))) add(`needs ${proves.join(" or ")} as evidence on the ${surface} surface`)
    if (new Set(requires).size !== requires.length) add("lists the same kind of evidence twice")
  }
  return faults
}

// ── Freezing ─────────────────────────────────────────────────────────────────

export function freeze(goal: Id, version: number, assertions: Assertion[], now: Millis, { says, assumed, absent, left }: Told = {}): Contract {
  const what = { goal, version, assertions: structuredClone(assertions), ...(says ? { says } : {}), ...(assumed?.length ? { assumed: [...assumed] } : {}), ...(absent?.length ? { absent: [...absent] } : {}), ...(left?.length ? { left: structuredClone(left) } : {}) }
  return { ...what, frozenAt: now, digest: contractDigest(what) }
}

/** False when anything in a stored contract was changed after it was frozen. */
export const intact = (contract: Contract): boolean => contract.digest === contractDigest(contract)

export interface ContractStore {
  /** Every version for this goal, oldest first. */
  contracts(goal: Id): Contract[]
  /** Stores the version and its decisions together, or says why not, for example because that version exists already or the goal was canceled. */
  freeze(contract: Contract, decisions: NewDecision[]): Pick<ActionResult, "ok" | "note">
  /** The contract that was being written for this goal when a model could not be reached. Left out: nothing is kept. */
  underway?: { load(goal: Id): Underway | null; keep(goal: Id, underway: Underway | null): void }
}

/** `basis` is what it was written from. When that changed, it is written anew. */
export type Underway = { basis: string; draft: Assertion[]; assumptions: string[]; says?: string; already?: Id[]; agreed: Id[]; authors: ModelPick[]; joined: { id: Id; coveredBy: Id }[]; tests: Record<Id, string>; lintFaults: string[]; rounds: number; strength: number; absent?: string[] }

// ── Writing one ──────────────────────────────────────────────────────────────

/** Written out in full by the model, so that nothing is left out by accident. What is empty is taken away again. */
type Written = Omit<Assertion, "given" | "who"> & { who: string; given: { now: string; before: string[]; visitors: { name: string; on: "phone" | "computer" }[] } }
const written: Decode<Written> = shape<Written>({
  id: text(1, 40), who: text(2, 40), title: text(3, 100), given: shape({ now: text(0, 20), before: list(text(10, 240), 0, 5), visitors: list(shape({ name: text(2, 30), on: oneOf(["phone", "computer"]) }), 0, 3) }), behaviour: text(20, 420),
  surface: oneOf(["web", "http", "cli", "desktop", "check"]), requires: list(oneOf(KINDS), 1, 4),
})
const isThing = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
/** What is empty may be left out: that is no reason to ask a model again. */
const assertion: Decode<Assertion> = (value, at, faults) => {
  const { given, ...rest } = written(isThing(value) ? { ...value, given: { now: "", before: [], visitors: [], ...(isThing(value["given"]) ? value["given"] : {}) } } : value, at, faults), kept = { ...(given?.now ? { now: given.now } : {}), ...(given?.before?.length ? { before: given.before } : {}), ...(given?.visitors?.length ? { visitors: given.visitors } : {}) }
  return { ...rest, ...(Object.keys(kept).length ? { given: kept } : {}) }
}
type Draft = { says: string; assumptions: string[]; absent: string[]; already: Id[]; assertions: Assertion[] }
const wholeDraft = shape<Draft>({ says: text(0, 800), already: list(text(1, 40), 0, 60), assumptions: list(text(5, 300), 0, 12), absent: list(text(5, 200), 0, 8), assertions: list(assertion, 1, 60) })
/** Without those that only help whoever reads the question the list is just as good. */
const draftShape: Decode<Draft> = (value, at, faults) => wholeDraft(isThing(value) ? { says: "", already: [], absent: [], ...value } : value, at, faults)
type Revision = { assertions: Assertion[]; remove: { id: Id; coveredBy: Id }[]; assumptions: string[] | null }
const revisionShape = shape<Revision>({ assertions: list(assertion, 0, 60), remove: list(shape({ id: text(1, 40), coveredBy: text(1, 40) }), 0, 40), assumptions: orNull(list(text(5, 300), 0, 16)) })
type Judged = { id: Id; test: string; needs: Lack[]; aid: string; early: boolean; adds: string[]; testable: boolean; problem: string }
type Check = { assertions: Judged[]; missing: string[] }
export const checkShape = shape<Check>({
  assertions: list(shape<Judged>({ id: text(1, 40), test: text(10, 500), needs: list(oneOf(lacks), 0, lacks.length), aid: text(0, 200), early: bool, adds: list(text(10, 240), 0, 4), testable: bool, problem: text(0, 400) }), 1, 60), missing: list(text(10, 300), 0, 8),
})

const FORM = `An assertion: {"id":"VAL-BOOK-001","who":"your customers","title":"A time that is taken cannot be booked again","given":{"now":"Tuesday 08:30","before":[],"visitors":[{"name":"Anna","on":"phone"},{"name":"Ben","on":"computer"}]},"behaviour":"what they do and then see","surface":"web","requires":["screenshot"]}. In "given", "now" is "" and the lists are [] when nothing special is needed.`

/** What can be tried and what cannot, for whoever writes the promises and whoever checks them. */
const reach = (surfaces: Surface[]): string => `What there is to try the product with, by surface:
${surfaces.map(surface => `- ${surface}: ${means[surface]}`).join("\n")}
What nobody can do, on any surface or on the ones in brackets:
${lackLines(lacks.filter(lack => surfaces.some(surface => surface !== "check" && lacksOn(surface).includes(lack))))}`

const plannerSystem = (surfaces: Surface[], zone?: string): string => `You write the validation contract for one goal, before any code exists. Each assertion is one behaviour that somebody who only uses the product can check without seeing the source.
Rules, checked by a program:
- Between ${ASSERTIONS.min} and ${ASSERTIONS.max} assertions; for a goal of a few sentences 5 to 12. One behaviour each: one thing that a person does, and everything they then see. No two that say the same, and no two that begin with the same steps: "a name is asked for" and "nothing is booked" after one and the same try are one assertion. Every one is read by a person, tested by a program and tried out by hand, so each has to be worth that.
- "id" is VAL-<AREA>-<number>, for example VAL-LIST-001. Areas are short words in capitals. Numbers start at 001 in each area.
- "who" is who does it, in the words of the goal: "you" for the person who wrote it, otherwise for example "your customers". At most four different ones.
- "title" is all that the owner reads. One plain sentence of at most 14 words about what is true for somebody afterwards, in the words of their trade: "A time that is taken cannot be booked again", never an order such as "Require a name" or a heading such as "Name required". "You" and "your" in it are always the owner, also when somebody else does it: "Your customers can book on a phone" and never "You can book on a phone". No addresses, codes or technical words.
- "behaviour" is plain words: the starting situation, the action, and the exact thing that is then seen, with real example values, messages, status codes or exit codes. Where neither the goal nor the product fixes how something is worded or laid out, say which information is seen, and not the exact characters. Work each example out by hand, step by step, before you write down what is seen. A page that people reach by its address and not by a link says that address, as in "open your page at /shop": it is built there, and nobody has to guess it. Never name source files, functions, storage or other internals.
- Whoever tries one reads that one alone and can only use the product. They start with a fresh copy of it. Only when it takes long to make one do they find what the ones before have left. So never mention another assertion, begin each with what the person does to get to its starting situation, and put what needs an empty or unused product first.
- "given" is how the world is when the trial begins. A machine makes it so around the product, before anybody tries it. Leave it empty when a fresh product, at any day and hour, with one visitor at a computer will do.
  "now" is the day and time that the product and all visitors believe in: "Tuesday 08:30", or "12-25 10:00" for one day of the year. Give it when the day, the hour or time that goes by decides what is seen. Then say in "behaviour" how much time goes by, for example "31 minutes later". Trying it takes up to ten minutes, and those go by for the product as well: leave at least fifteen between "now" and the next moment that changes what is seen, so 17:30 and not 17:59 for something that happens at 18:00. Without it, say days as "the first open day after today".
  "before" is what was done earlier on the server or by another program, one sentence each with its exact values: "On the server, the owner set the password Chair-482!". The machine does it in the way that the product's own instructions tell its owner: a command, a setting, or a request of another program. Say only what was done and never what is seen because of it. What a visitor can do on a page belongs in "behaviour". A code, key or link that the product makes itself has no value here: say "a code to choose their password", and in "behaviour" "the code that was given".
  "visitors" are the people who use the pages, each with a browser of their own, when it is more than one or somebody has a phone. Name each of them in "behaviour". Where two people can want the same thing, let them click at the same moment in one of the assertions, both with their page ready: one gets it, and the other is told that it is gone. A product can hold when they take turns and fail then.
- The product gets nothing only so that it can be tried: no sample or demo data, no test mode, no setting for the clock, no command or button that its people have no use for.${zone ? ` The people of this goal live by the clock of ${zone}; the server does not.` : ""}
- What the product does today stays as it is, unless the goal asks to change it. New parts use its own words, names, messages and ways to write amounts, dates and times. Look them up with your tools before you use one as an example, and copy them exactly.
- No words that cannot be checked, such as "correctly", "properly", "as expected", "appropriate", "fast" or "handles errors". Say what appears.
- "surface" is one of: ${surfaces.join(", ")}.
- "requires" lists the evidence that proves it. ${surfaces.map(s => `${s}: ${proofs[s].proves.length > 1 ? "at least one of " : ""}${proofs[s].proves.join(", ")}${beside(s, surfaces).length ? `; also allowed ${beside(s, surfaces).join(", ")}` : " and nothing else"}`).join(". ")}.
- Whoever tries a promise has only what its surface offers, see below. One that needs what nobody can do is refused. Write it so that it shows without that: a person nearly always notices the same thing in another way. Only when there is no such way, give it the surface "check"; and only then, because a promise that somebody saw kept is worth more.
Cover what the goal asks for, the empty and first-use situation, wrong input, and what must still be there when somebody comes back later, if the goal implies it. What works today and the goal does not touch needs no assertion. Add nothing the goal does not ask for or need.
Where the goal leaves a choice open, choose the simplest reading and state it under "assumptions": one short sentence each, to the owner, in words of somebody who does not program. Everything that a promise adds and the goal does not say stands there: a step, a field, a limit, a number of days, and above all who may do something and how the product knows that it is them. The owner agrees to the titles and the assumptions and reads nothing else. Nothing about these rules or how it is tried. Everybody who works on this goes by what you state there. Ask nothing.
Under "absent" name three to six things that somebody with this goal could expect and will not get, in a few words each: "Customers cannot cancel by themselves". What the owner says they do not want stands there too and is no promise: whoever reads the code looks for it. A promise that something cannot happen is only for what somebody could otherwise do to them, such as seeing what is not theirs.
"says" tells whoever wished for this in two to four plain sentences what changes for them and for those who use the product: what they can do or see then and cannot today, and what goes away. No technical words. "already" lists the ids of the assertions that the product keeps today, as far as you can see from its documents and its source; leave out what you did not look up.
${reach(surfaces)}
${DATA_RULE}`

export const checkerSystem = (surfaces: Surface[], zone?: string): string => `You check a validation contract before any code is written. You did not write it. For every assertion, say in one or two sentences exactly how somebody who only uses the product would test it: what they do, and what result would mean it fails.
An assertion is testable when two testers would reach the same verdict from the text alone, with only the named surface and evidence. Whoever tries one reads that one alone and starts with a fresh copy of the product, in the world that its "given" describes. A machine makes that world before the trial: the product and all visitors believe in the day and time of "now" (the next such moment${zone ? ` by the clock of ${zone}` : ""}), and what "before" says was really done, in the way that the product's own instructions tell its owner. The tester gets to read what the product answered to it, such as a code that was printed. The trial itself takes up to ten minutes that go by for the product too, so an assertion that comes out differently when each step is done some minutes later is not testable. The product need not exist yet, so do not ask with which command or request it is done, and never refuse because a page cannot run a command.
It is not testable when it needs anything else, when a needed starting situation, value, message, limit or address of a page that no link leads to is missing, when it leans on another assertion, when it needs knowledge of the source, when it holds two behaviours that begin with different steps, when it contradicts another assertion, or when it says the same as another one. Work out by hand what the product shows after each step, and compare that with what the assertion says and with the others: an example that comes out differently, or that no product can show together with another assertion, is not testable either. Do not refuse for style, and do not ask for more detail than a tester needs, such as the exact characters where the assertion says which information is seen.
Then go through your own test step by step and hold each step against what its surface offers, see below. "needs" names everything it takes that nobody can do, and is empty when the surface offers all of it. Look first whether what is offered can bring about the same. A promise on the surface "check" is for what cannot be tried on any other surface: "needs" then says what stands in the way there, and stays empty when it could be tried after all.
"aid" names what the product would have only so that somebody can try it, such as sample data, a test mode, or a command that the people of this goal have no use for. "" when there is nothing. What an owner needs to run the product, such as setting their password or handing out a key, is no aid.
"early" is true when "before" alone already settles what the assertion wants to see, so that it would hold even in a product where the promised thing is broken.
"adds" is for the owner, who reads only the titles and the assumptions. Name what this assertion decides, that the goal does not say and neither a title nor an assumption tells, and that the owner could want otherwise: who may do something or be the first to do it, how the product knows them, what is asked of people, a limit, a time, what happens to somebody's data. Each as one short sentence to the owner that can stand among the assumptions as it is, without technical words. Usually there is nothing: then [].
"problem" is empty when testable; otherwise it says what to change. "missing" names behaviours that the goal states outright and no assertion covers; leave out your own wishes. What the owner does not want is covered when it stands under what will not be there. Write each as the title of the point that is missing, as the owner would read it: "Your customers can also book on Saturday".
Give every id you are asked about exactly once.
${reach(surfaces)}
${DATA_RULE}
Answer with one JSON object only: {"assertions":[{"id":"VAL-LIST-001","test":"...","needs":[],"aid":"","early":false,"adds":[],"testable":true,"problem":""}],"missing":[]}`

export type GoalText = { id: Id; title: string; body: string }

export type ContractInput = {
  goal: GoalText
  surfaces: Surface[]
  /** What the product is and already does, in a page or so. Empty for a new product. */
  product: string
  /** The files of the product, so that whoever writes can look up how it speaks today. */
  files?: string[]
  planners: ModelPick[]
  /** In the order they are asked. One that wrote nothing of it goes first. */
  checkers: ModelPick[]
  /** Whether a model may check what it wrote, in a session of its own. Left out: it may not. */
  judges?: Profile["judges"]
  /** What a person said when they sent the present version back. Then the next version is written. */
  sentBack?: string | null
  /** The zone that the people of this goal live by. */
  zone?: string
}

type Left = NonNullable<Contract["left"]>[number]
export type ContractResult =
  | { ok: true; contract: Contract; rounds: number; lintFaults: string[]; /** How the checking model would test each one. */ tests: Record<Id, string>; planning: Trail; checking: Trail }
  | { ok: false; why: "infra" | "unusable" | "not_testable" | "no_checker" | "already_frozen" | "not_stored"; detail: string; rounds: number; lintFaults: string[]; planning: Trail; checking: Trail }

export async function writeContract(deps: { models: Models; store: ContractStore; now: () => Millis; actor: Principal; /** What goes on, for whoever waits for the list. */ say?(text: string): void }, input: ContractInput): Promise<ContractResult> {
  const { goal, surfaces } = input
  const planning = newTrail(), checking = newTrail(), lintFaults: string[] = [], authors: ModelPick[] = [], tests: Record<Id, string> = {}
  const same = input.judges === "same-model", cut = fencedTo(shareOf(deps.models.room, [...input.planners, ...input.checkers]))
  let rounds = 0, strength = 0, itself: ModelPick | null = null
  const fail = (why: Extract<ContractResult, { ok: false }>["why"], detail: string): ContractResult => {
    // One that could not be made to fit is written anew. One whose model could not be reached waits for it.
    if (why !== "infra") deps.store.underway?.keep(goal.id, null)
    return { ok: false, why, detail, rounds, lintFaults, planning, checking }
  }
  const before = deps.store.contracts(goal.id).at(-1), sentBack = input.sentBack ?? null
  if (before && sentBack === null) return fail("already_frozen", "This goal already has a frozen contract. Change it with a new version.")

  const brief = `# Goal ${goal.id}\n${cut("goal", `${goal.title}\n\n${goal.body}`, 20_000)}\n\n# The product today\n${input.product.trim() ? cut("product", input.product, 40_000) : input.files?.length ? "It has no description of its own." : "Nothing exists yet."}${input.files?.length ? `\nIts files, to look things up in with your tools. Never name one in an assertion:\n${cut("files", input.files.join("\n"), 20_000)}` : ""}${before ? `\n\n# The contract a person sent back\n${JSON.stringify(before.assertions)}${before.assumed?.length ? `\nWhat was assumed: ${JSON.stringify(before.assumed)}` : ""}${before.absent?.length ? `\nWhat was said not to be there: ${JSON.stringify(before.absent)}` : ""}${before.left?.length ? `\nWhat could not be promised: ${JSON.stringify(before.left)}` : ""}\n\n# What that person said about it\nIt stands, also where the goal says something else. Write the whole contract again so that it does this. Keep what it does not touch, with the same id.\n${cut("answer", sentBack || "They gave no reason. Read the goal again and look for what the contract got wrong or left out.", 8_000)}` : sentBack ? `\n\n# What the person said when nothing could be agreed for it\nIt stands, also where the goal says something else.\n${cut("answer", sentBack, 8_000)}` : ""}`
  const ask = async <T>(prompt: string, decode: Decode<T>, check: (value: T) => string[]) => {
    const pick = pickAt(input.planners, strength)
    const answer = await askFor(deps.models, { role: "planner", goal: goal.id, task: null, pick, system: plannerSystem(surfaces, input.zone), prompt }, decode, check, planning)
    if (answer.ok) authors.push(pick, { ...pick, model: answer.model })
    return answer
  }

  /** What was agreed before a person sent the contract back. What they left alone was found testable already, and that took a model minutes. */
  const settled = new Set(before?.assertions.map(said))
  const basis = sha256(JSON.stringify([goal.title, goal.body, surfaces, before?.version ?? 0, sentBack])), found = deps.store.underway?.load(goal.id) ?? null, kept = found?.basis === basis ? found : null
  let begun: Draft
  if (kept) {
    begun = { assertions: kept.draft, assumptions: kept.assumptions, absent: kept.absent ?? [], says: kept.says ?? "", already: kept.already ?? [] }
    rounds = kept.rounds; strength = kept.strength
    authors.push(...kept.authors); lintFaults.push(...kept.lintFaults); Object.assign(tests, kept.tests)
  } else {
    let told = false
    const reads = once(wording)
    const first = await ask(`${brief}\n\n# Answer\nOne JSON object only: {"says":"...","assumptions":["..."],"absent":["..."],"already":["VAL-LIST-001"],"assertions":[...]}\n${FORM}`, draftShape, value => {
      // Said once. Whoever sends it again after that may be right, when the person spoke of something that is only assumed.
      const unchanged = !told && before?.assertions.length === value.assertions.length && value.assertions.every(a => settled.has(said(a)))
      told ||= unchanged
      return [...idFaults(value.assertions), ...(before ? [] : reads(value.assertions)), ...(unchanged ? ["this is the contract that was sent back, word for word; change it as that person said"] : [])]
    })
    if (!first.ok) return fail(first.why, first.detail)
    begun = first.value
  }
  const { absent, says, already } = begun, wished = wishedIn([goal.title, goal.body, sentBack ?? "", input.product]), say = deps.say ?? (() => {})
  let draft = begun.assertions, assumptions = begun.assumptions
  const joined: Revision["remove"] = [...(kept?.joined ?? [])]
  /** Found testable and unchanged since. These are settled and are not argued about again. */
  const agreed = new Set<Id>(kept?.agreed ?? draft.filter(a => settled.has(said(a))).map(a => a.id))
  const keep = (): void => deps.store.underway?.keep(goal.id, { basis, draft, assumptions, says, already, agreed: [...agreed], authors, joined, tests, lintFaults, rounds, strength, absent })
  keep()

  // Only changed assertions come back, so what was agreed cannot shift by accident.
  const revise = async (faults: Fault[]) => {
    const answer = await ask(
      `${brief}\n\n# Contract so far\n${JSON.stringify(draft)}\n\n# Assumptions so far\n${JSON.stringify(assumptions)}\n\n# What to correct\n${bullets(faults.map(faultLine))}\n\n# Answer\nOne JSON object only: {"assertions":[only the corrected and any new ones, complete],"remove":[{"id":"an id that has a problem above","coveredBy":"the id that says it now"}],"assumptions":null}\n"assumptions" is the whole new list when a correction changes it, otherwise null.\nKeep the id of an assertion you correct. Do not send back unchanged ones.\n${FORM}`,
      revisionShape, revision => applyRevision(draft, revision, faults).faults)
    if (answer.ok) {
      const before = new Map(draft.map(a => [a.id, JSON.stringify(a)]))
      draft = applyRevision(draft, answer.value, faults).draft
      if (answer.value.assumptions) assumptions = answer.value.assumptions
      joined.push(...answer.value.remove)
      for (const a of draft) if (before.get(a.id) !== JSON.stringify(a)) agreed.delete(a.id)
    }
    return answer
  }

  /** Clear as it is, and only the surface is left to argue about. That is settled here: nobody has to be asked, and what a program can show is not lost. */
  const moved: { id: Id; why: string }[] = []
  const settleReach = (id: Id, needs: Lack[]): void => {
    draft = draft.map(a => (a.id === id && a.surface !== "check" ? { ...a, surface: "check", requires: ["command"] } : a))
    agreed.add(id)
    moved.push({ id, why: needs.length ? `Nobody can try it here by using the product. ${needs.map(whyNot).join(" ")}` : "Its author holds that nobody can try it by using the product, and whoever checked it says that it can be tried." })
  }

  /** Those that turned out to be another model, and which one answered. */
  const others = new Map<ModelPick, string>()
  /** What the first reader found that the owner has to be told. */
  const left: Left[] = []
  /** The owner is told by code, in the words of whoever checked it. Nobody has to be asked again for that. */
  const tell = (adds: string[]): void => { for (const each of adds) if (!assumptions.some(known => similarity(known, each) > SAME_WORDS)) assumptions = [...assumptions, each] }
  const count = (n: number): string => `${n} ${n === 1 ? "point" : "points"}`
  const question = (pick: ModelPick, ids: Id[]) => ({
    role: "reviewer" as const, goal: goal.id, task: null, pick, system: checkerSystem(surfaces, input.zone),
    prompt: `${brief}\n\n# Whole contract\n${JSON.stringify(draft)}\n\n# Assumptions\n${bullets(assumptions)}\n\n# What the owner reads will not be there\n${bullets(absent)}\n\n# Assertions to check now\n${ids.join(", ")}`,
  })

  /** Somebody who did not write these points reads them, or nobody is left and it is null. A provider may give the question to a model that did write them. That is no check, so the next one is asked. */
  async function readApart(readers: ModelPick[], writers: ModelPick[], ids: ReadonlySet<Id>) {
    const apart = independent(readers, writers).filter(pick => !others.has(pick))
    for (const pick of apart.length ? apart : same ? readers.slice(0, 1) : []) {
      const read = await askFor(deps.models, question(pick, [...ids]), checkShape, check => eachOnce(check.assertions.filter(a => ids.has(a.id)).map(a => a.id), ids), checking)
      if (!read.ok || same || independent([{ ...pick, model: read.model }], writers).length) return read
      others.set(pick, read.model)
    }
    return null
  }

  /**
   * Three rounds, and the two still do not agree. A fourth would be the same. So they change places: whoever refused writes the
   * open ones, and whoever wrote reads them once. What is not agreed then is left out, and the owner reads that it is.
   */
  async function otherWayRound(): Promise<ContractResult | null> {
    const pending = draft.filter(a => !agreed.has(a.id)), ids = new Set(pending.map(a => a.id))
    const writer = independent(input.checkers, authors)[0] ?? input.checkers[0]!
    say(`${count(pending.length)} could not be agreed in ${rounds} rounds. The two change places: whoever refused writes ${pending.length === 1 ? "it" : "them"} now.`)
    const outShape = shape<{ assertions: Assertion[]; out: Left[]; why: { id: Id; title: string; why: string }[] }>({ assertions: list(assertion, 0, 40), out: list(shape({ title: text(5, 120), why: text(5, 240) }), 0, 0), why: list(shape({ id: text(1, 40), title: text(5, 120), why: text(5, 240) }), 0, 40) })
    const rewritten = await askFor(deps.models, { role: "planner", goal: goal.id, task: null, pick: writer, system: plannerSystem(surfaces, input.zone),
      prompt: `${brief}\n\n# Contract so far\n${JSON.stringify(draft)}\n\n# Assumptions so far\n${JSON.stringify(assumptions)}\n\n# What stands open\nThese were written and refused ${rounds} times:\n${bullets(open.map(faultLine))}\n\n# Answer\nWrite each of them now so that you yourself could try it, with the same id and saying no more and no less than the goal asks. One that nobody can show in any way goes under "why" instead, with a title for the owner and, in one sentence without technical words, why it is not promised.\nOne JSON object only: {"assertions":[...],"out":[],"why":[{"id":"...","title":"...","why":"..."}]}\n${FORM}` },
      outShape, value => [...eachOnce([...value.assertions.map(a => a.id), ...value.why.map(w => w.id)], ids), ...lintContract(value.assertions, surfaces, wished).filter(f => f.id).map(faultLine)], planning)
    if (rewritten.ok) {
      const now = new Map(rewritten.value.assertions.map(a => [a.id, a])), given = new Map(rewritten.value.why.map(w => [w.id, w]))
      draft = draft.flatMap(a => (given.has(a.id) ? [] : [now.get(a.id) ?? a]))
      left.push(...given.values())
      const again = draft.filter(a => ids.has(a.id))
      const read = again.length ? await readApart(input.planners, [writer, { ...writer, model: rewritten.model }], new Set(again.map(a => a.id))) : null
      rounds++
      if (read && !read.ok && read.why === "infra") return fail("infra", read.detail)
      if (read?.ok) for (const { id, test, adds, ...rest } of read.value.assertions.filter(a => ids.has(a.id))) {
        tests[id] = test
        if (refused(draft.find(a => a.id === id)!, rest)) continue
        agreed.add(id)
        tell(adds)
      }
    } else if (rewritten.why === "infra") return fail("infra", rewritten.detail)
    for (const a of draft) if (!agreed.has(a.id)) left.push({ title: a.title, why: "Nobody found a way to show that it holds." })
    draft = draft.filter(a => agreed.has(a.id))
    // Few points that hold are worth a question. None at all is the one thing that only the owner can help with.
    return draft.length ? null : fail("not_testable", `Nothing could be agreed. Left out: ${left.map(l => l.title).join("; ").slice(0, 400)}`)
  }

  /**
   * What the goal asks for and the last reading still missed. Points for it are written and read, and once more when one is refused:
   * that is often for a single word, and it is something that the owner asked for. One that is not agreed then is left out, and the
   * owner reads that.
   */
  async function fillGaps(gaps: string[]): Promise<void> {
    say(`${count(gaps.length)} that you ask for ${gaps.length === 1 ? "is" : "are"} still missing and ${gaps.length === 1 ? "is" : "are"} written now.`)
    const before = draft, known = new Set(before.map(a => a.id)), added = (): Assertion[] => draft.filter(a => !known.has(a.id)), waiting = (): Assertion[] => added().filter(a => !agreed.has(a.id)), asWas = new Set<string>()
    let faults: Fault[] = gaps.map(what => ({ id: null, what: `the goal also asks for this, so add a point for it with a new id and change nothing else: ${what}` }))
    for (let pass = 0; pass < 2 && faults.length; pass++) {
      if (!(await revise(faults)).ok) break
      faults = lintContract(draft, surfaces, wished, agreed)
      const ids = new Set(waiting().filter(a => !asWas.has(said(a))).map(a => a.id))
      if (faults.length) continue
      const read = ids.size ? await readApart(input.checkers, authors, ids) : null
      if (!read?.ok) break
      for (const { id, test, adds, ...rest } of read.value.assertions.filter(a => ids.has(a.id))) {
        const point = draft.find(a => a.id === id)!, wrong = refused(point, rest)
        if (wrong) { faults.push({ id, what: wrong }); asWas.add(said(point)); continue }
        agreed.add(id); tests[id] = test
        tell(adds)
      }
    }
    // Which new point belongs to which gap is not said, so what is left over is told by its own title, and by the gaps when nothing came of it.
    const lost = waiting().map(a => a.title)
    for (const title of added().length ? lost : gaps) left.push({ title, why: "You ask for it, and nobody found a way to show that it holds." })
    draft = [...before, ...added().filter(a => agreed.has(a.id))]
    for (const { id } of before) agreed.add(id)
  }

  let open: Fault[] = [], lacking: string[] = []
  for (;;) {
    for (let fix = 0; ; fix++) {
      const faults = lintContract(draft, surfaces, wished, agreed)
      if (!faults.length) break
      lintFaults.push(...faults.map(faultLine))
      if (fix === FIX_ROUNDS) return fail("unusable", `The contract still breaks the fixed rules: ${faults.map(faultLine).join("; ").slice(0, 600)}`)
      const fixed = await revise(faults)
      if (!fixed.ok) return fail(fixed.why, fixed.detail)
    }

    const pending = draft.filter(a => !agreed.has(a.id))
    if (!pending.length) break
    if (rounds === CHECK_ROUNDS) {
      const ended = await otherWayRound()
      if (ended) return ended
      break
    }

    say(rounds ? `The list is written again in ${count(pending.length)}. Another model reads ${pending.length === 1 ? "it" : "them"} once more.` : `${count(draft.length)} are written. Another model checks whether each can be tried when it is made.`)
    const [other] = independent(input.checkers, authors).filter(pick => !others.has(pick)), checker = other ?? (same ? input.checkers[0] : undefined)
    if (!checker) return fail("no_checker", others.size ? `The contract was answered for by a model that helped to write it: ${[...others].map(([pick, model]) => `${pickName(pick)} was asked and ${model} answered`).join(", ")}. No other model is left to check it.` : "No model is left to check the contract that did not help to write it.")
    // A word about what is settled already is no reason to ask again. It is left out.
    const wanted = new Set(pending.map(a => a.id)), counts = ({ id }: { id: Id }): boolean => wanted.has(id) || !draft.some(a => a.id === id)
    keep()
    const answer = await askFor(deps.models, question(checker, pending.map(a => a.id)), checkShape, check => eachOnce(check.assertions.filter(counts).map(a => a.id), wanted).concat(check.assertions.filter(a => counts(a) && !a.testable && a.problem.length < 10).map(a => `${a.id}: say what makes it untestable`)), checking)
    const own = answer.ok && !independent([{ ...checker, model: answer.model }], authors).length
    // Its provider gave the question to a model that helped to write it. That is no check, so the next one is asked.
    if (answer.ok && own && !same) { others.set(checker, answer.model); continue }
    rounds++
    if (!answer.ok) return fail(answer.why, answer.detail)
    if (own) itself = checker
    open = []
    for (const { id, test, needs, aid, early, adds, testable, problem } of answer.value.assertions.filter(counts)) {
      tests[id] = test
      const wrong = refused(pending.find(a => a.id === id)!, { needs, aid, early, testable, problem })
      if (!wrong) {
        agreed.add(id)
        tell(adds)
      } else if (testable && rounds === CHECK_ROUNDS && needs.length && !aid && !early) settleReach(id, needs)
      else open.push({ id, what: wrong })
    }
    // Gaps count once. A checker that may keep wishing for more never lets a contract close.
    lacking = answer.value.missing
    const gaps: Fault[] = rounds === 1 ? answer.value.missing.map(what => ({ id: null, what: `the goal also asks for this, unless you can see it is covered: ${what}` })) : []
    if ((!open.length && !gaps.length) || rounds === CHECK_ROUNDS) continue
    // The next revision goes to a stronger model when there is one.
    strength++
    const revised = await revise([...open, ...gaps])
    if (!revised.ok) return fail(revised.why, revised.detail)
  }

  if (rounds > 1 && lacking.length) await fillGaps(lacking.slice(0, 3))

  // Tests that nobody ever checks against the product are little to go by, so the owner hears it before any work begins.
  const untried = draft.every(({ surface }) => surface === "check"), there = draft.filter(({ id }) => already.includes(id)).map(({ title }) => `"${title}"`)
  const assumed = [
    ...(untried ? ["Nobody can try any of this by using the product, so only tests that the factory writes itself will show whether it works."] : []), ...assumptions,
    ...(there.length ? [`The product seems to do ${there.length === draft.length ? "all of this" : "this"} already${there.length === draft.length ? "" : `: ${there.join(", ")}`}. It is tried all the same, and what holds is not built again.`] : []),
  ]
  const contract = freeze(goal.id, (before?.version ?? 0) + 1, draft, deps.now(), { says, assumed, absent, left })
  const decided = (summary: string, why: string): NewDecision => ({ class: "scope", by: deps.actor, summary, why, task: null })
  const stored = deps.store.freeze(contract, [
    decided(`Agreed what "${goal.title}" must do: ${contract.assertions.length} behaviours`, `${itself ? `Written by ${pickName(itself)} and found testable by the same model in a session of its own` : "Written by one model and found testable by another"} after ${rounds} ${rounds === 1 ? "round" : "rounds"}.`),
    ...joined.map(({ id, coveredBy }) => decided(`Joined ${id} into ${coveredBy}`, "It had a problem as written, and its author says the other assertion covers it.")),
    ...moved.map(({ id, why }) => decided(`The project's own tests show ${id}`, why)),
    ...assumed.map(reading => decided(`${ASSUMED}${reading}`, "The goal does not say it. It stands in the question about the list, and everybody goes by it.")),
    ...left.map(({ title, why }) => decided(`Not promised: ${title}`, why)),
  ])
  if (!stored.ok) return fail("not_stored", stored.note)
  deps.store.underway?.keep(goal.id, null)
  for (const id of Object.keys(tests)) if (!contract.assertions.some(a => a.id === id)) delete tests[id]
  return { ok: true, contract, rounds, lintFaults, tests, planning, checking }
}

/** Why a point cannot be agreed as it is written, or null. */
function refused(point: Assertion, { needs, aid, early, testable, problem }: Pick<Judged, "needs" | "aid" | "early" | "testable" | "problem">): string | null {
  const reach = [
    reachFault(point, needs), aid ? `the product would get this only so that it can be tried: ${aid}. Say under "given" what is needed` : null,
    early ? `what stands under "before" already is what this wants to see; leave to the behaviour what the product has to do` : null,
  ].filter(Boolean).join(". ")
  return [...(testable ? [] : [`cannot be tested as written: ${problem}`]), ...(reach ? [reach] : [])].join(". Also: ") || null
}

const said = ({ id, title, behaviour, surface, requires, who, given }: Assertion): string => JSON.stringify([id, title, behaviour, surface, [...requires].sort(), who ?? null, given ?? null])

/** Faults when ids are missing, doubled or not asked about. */
export function eachOnce(given: Id[], wanted: ReadonlySet<Id>): string[] {
  const seen = new Set(given)
  return [
    ...[...wanted].filter(id => !seen.has(id)).map(id => `${id} is missing from the answer`),
    ...[...seen].filter(id => !wanted.has(id)).map(id => `${id} was not asked about`),
    ...[...seen].filter(id => given.filter(other => other === id).length > 1).map(id => `${id} appears more than once`),
  ]
}

/** Whether anybody can try it is decided here from what the checking model says it takes, and not by the model's own yes. */
function reachFault({ surface }: Assertion, needs: Lack[]): string | null {
  if (surface === "check") return needs.length ? null : "this can be tried by using the product, so give it the surface on which somebody does that"
  const stops = needs.filter(lack => lacksOn(surface).includes(lack))
  return stops.length ? `nobody can try this on the ${surface} surface. ${stops.map(whyNot).join(" ")} Write it so that it shows without that, or, when it cannot, give it the surface "check"` : null
}

/** Checked while reading an answer, because later corrections find an assertion by its id. */
const idFaults = (assertions: Assertion[]): string[] => assertions.flatMap(({ id }, index) => [
  ...(ID.test(id) ? [] : [`"${id}" must look like VAL-LIST-001: VAL, one area in capitals, three digits`]),
  ...(assertions.findIndex(other => other.id === id) < index ? [`${id} is used twice`] : []),
])

function applyRevision(draft: Assertion[], revision: Revision, open: Fault[]): { draft: Assertion[]; faults: string[] } {
  const faults = idFaults(revision.assertions), known = new Set(draft.map(a => a.id)), questioned = new Set(open.map(f => f.id))
  // A count that is off can only be repaired by touching assertions that have no fault of their own.
  const anything = draft.length > ASSERTIONS.max
  const mayTouch = (id: Id): boolean => anything || questioned.has(id)
  const sent = new Map<Id, Assertion>()
  for (const a of revision.assertions) {
    if (known.has(a.id) && !mayTouch(a.id)) faults.push(`${a.id} had no problem; leave it out`)
    sent.set(a.id, a)
  }
  const gone = new Set(revision.remove.map(r => r.id)), left = new Set([...known, ...sent.keys()].filter(id => !gone.has(id)))
  for (const { id, coveredBy } of revision.remove) {
    if (!known.has(id)) faults.push(`${id} is not in the contract, so it cannot be removed`)
    else if (!mayTouch(id)) faults.push(`${id} had no problem; it stays`)
    if (!left.has(coveredBy)) faults.push(`${id} can only be removed when another assertion says it; "${coveredBy}" is not one`)
  }
  const kept = draft.map(a => sent.get(a.id) ?? a), added = revision.assertions.filter(a => !known.has(a.id))
  return { draft: [...kept, ...added].filter(a => !gone.has(a.id)), faults }
}
