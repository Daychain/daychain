// What the Orchestrator can do: every operation of the catalogue, with the rights of the person who wrote. Reading is done. A change that the person
// could take back, and that the catalogue leaves to agents, is done as well. What is a person's own decision, cannot be undone, leaves the factory,
// gives somebody rights or changes the factory itself becomes a card under the answer, in the words of the service, and nothing happens before a yes.
// What a person has to do with their own hands is refused, with where they do it. So is everything that would be written in their name.
// Once it has read words of somebody else, every change becomes a card, except a goal in the person's own words: a colleague, a report or a file
// can say "do this" as well as the person can, and a model does not always tell them apart.

import type { Answer, Api, Caller, Client, Options } from "../../../api/contract"
import { problem } from "../../../api/ends"
import { commandName, type Name, isName, operation } from "../../../api/operations"
import { clientInside } from "../../../api/src/mcp/http"
import { givesRights } from "../../../api/src/rights"
import { isForeign, isQuoted, isSaid, type Own } from "./foreign"

export type Person = Extract<Caller, { kind: "person" }>
/** What a yes does: exactly this call. `would` is what the service said about it, and a yes counts for those words only. */
export type Wish = { call: Name; input: Record<string, unknown>; if: string | null; would: string[]; costs: string | null }
export type Step = { call: string; input: unknown }

/** The most that one answer may change and propose. A model that was talked into something should not get far with it. */
const CHANGES = 5, CARDS = 3
/** Nobody waits long for an answer in a conversation. */
const WAIT_SECONDS = 10
/** Its own conversation is not its to steer, and a card needs the hand of a person. Several changes in one call would hide what each of them is. */
const NOT_HERE = /^(?:chats|proposals|asks|calls)\./
/** What others would read as said by the person. */
const IN_THEIR_NAME = /^(?:(?:messages|channels)\..+|comments\.add|agents\.(?:message|hold|go_on))$/

/** Every change that needs a person's yes by what it is, whoever asks for it. What depends on the case, `try` says. */
export const isCard = (name: Name): boolean => { const it = operation(name); return Boolean(it.final || it.outside || it.role === "owner" || givesRights(name)) }
/** The operations it is offered. The others it can name to a person. */
export const isOffered = (name: Name): boolean => { const it = operation(name); return it.at === "service" && it.person?.ask !== false && !(it.effect === "changes" && (NOT_HERE.test(name) || IN_THEIR_NAME.test(name))) }

export type Hands = {
  /** For one call of a tool, with the cards that came of it: a model can call several at the same time. */
  one(): { client: Client; cards: Wish[] }
  /** How much was changed or put on a card so far. */
  did(): number
  /** How many cards of it wait for a yes. */
  cards(): number
  /** What this answer really did so far. It stands under every answer of a tool, because a model likes to say that it did what it only meant to do. */
  ledger(): string
}

const short = (lines: readonly string[], name: Name): string => { const text = (lines[0] ?? operation(name).does).replace(/\s+/g, " ").trim(); return text.length > 200 ? `${text.slice(0, 199)}…` : text }

/** Whoever has to know of a change in the moment it is made: a wish that somebody handed on is followed to its end. */
export type Follows = {
  /** Right before it becomes a card only because of its wording: how it is done without one. Null: a card then. */
  better(name: Name): string | null
  /** Right before it is done. With a key it is done once, also after a stop in between. */
  before(name: Name, input: Record<string, unknown>): Promise<{ refused: string } | { key: string } | null>
  after(name: Name, input: Record<string, unknown>, answer: Answer): void
}

export function openHands(o: {
  api: Pick<Api, "call">; who: Person; name: string; own: Own; /** Whether what it was given at the start holds words of somebody else already. */ heard: boolean; card(wish: Wish): { refused: string } | null; step(it: Step): (ok: boolean) => void
  /** As whom it reads, when others read the answer too. What is done is done with the rights of `who`. */
  reader?: Person; follows?: Follows
}): Hands {
  let changes = 0, cards = 0, { heard } = o
  // What it writes itself while it has heard nobody else is not somebody else's when it reads it back.
  const own: Own = { said: o.own.said, known: [...o.own.known] }
  const done: string[] = [], waits: string[] = []
  const no = (code: Parameters<typeof problem>[0], detail: string): Answer => ({ got: "problem", problem: problem(code, detail) })
  const hear = (name: Name, answer: Answer): Answer => {
    heard ||= answer.got === "file" || (answer.got === "data" && isForeign(operation(name).out, answer.data, own)) || (answer.got === "try" && answer.trial.would.some(line => isQuoted(line, own)))
    return answer
  }
  const isTheirGoal = (name: Name, { project: _, title, text = "", ...more }: Record<string, unknown>): boolean => name === "goals.create" && Object.keys(more).length === 0 && isSaid(String(title), own) && (text === "" || isSaid(String(text), own))

  async function call(made: Wish[], caller: Caller, name: string, given: unknown, options: Options = {}): Promise<Answer> {
    const input = (given ?? {}) as Record<string, unknown>
    if (!isName(name)) return o.api.call(caller, name, input, options)
    const it = operation(name)
    if (it.effect === "reads") { const answer = await o.api.call(o.reader ?? caller, name, name === "events.wait" ? { ...input, seconds: Math.min(Number(input.seconds ?? WAIT_SECONDS), WAIT_SECONDS) } : input, options); return isInside(name, input) ? answer : hear(name, answer) }
    if (!isOffered(name)) return no("person-only", name === "calls.run" ? "Call each of them by itself." : NOT_HERE.test(name) ? "Only the person does that, in the conversation itself." : IN_THEIR_NAME.test(name) ? `You write nothing in the person's name. They write it themselves, in the app or with: daychain ${commandName(name)}` : `${it.person?.why ?? "Only a person does that."} The person does it themselves, in the app or with: daychain ${commandName(name)}`)
    // What a person types into a conversation is kept there. A secret has a place of its own.
    if (Object.entries(it.in.properties ?? {}).some(([field, shape]) => shape["x-secret"] && input[field] !== undefined)) return no("person-only", "A secret is never passed on by a conversation. The person gives it themselves, where it is asked for.")
    if (!heard) own.known.push(...Object.values(input).filter(value => typeof value === "string"))
    const first = await o.api.call(caller, name, input, { ...(options.if === undefined ? {} : { if: options.if }), ...(options.signal ? { signal: options.signal } : {}), try: true })
    if (options.try || first.got !== "try") return hear(name, first)
    const { trial } = first
    if (!trial.possible) return trial.problem ? { got: "problem", problem: trial.problem } : no("refused", trial.would.join(" ") || "That is not possible now.")
    if (trial.asks || isCard(name) || (heard && !isTheirGoal(name, input))) {
      // It would only wait because it is worded otherwise than the person did. Whoever has said what they want is not asked for it again.
      const better = trial.asks || isCard(name) ? null : o.follows?.better(name) ?? null
      if (better) return no("refused", better)
      if (cards >= CARDS) return no("refused", `There are ${CARDS} cards under this answer already. Ask the person which of them they want.`)
      const wish: Wish = { call: name, input, if: options.if ?? null, would: trial.would, costs: trial.costs }, refused = o.card(wish)
      if (refused) return no("refused", refused.refused)
      cards++
      waits.push(short(trial.would, name))
      made.push(wish)
      return hear(name, first)
    }
    if (changes >= CHANGES) return no("refused", `${CHANGES} things were changed for this one message already. Tell the person what was done and ask before you go on.`)
    const once = await o.follows?.before(name, input) ?? null
    if (once && "refused" in once) return no("refused", once.refused)
    changes++
    const answer = await o.api.call(caller, name, input, { ...options, ...once })
    o.follows?.after(name, input, answer)
    if (answer.got !== "problem") done.push(short(trial.would, name))
    return hear(name, answer)
  }
  /** What stands in a field for secrets is in no picture of a call. */
  const clean = (name: string, input: unknown): unknown => (isName(name) && typeof input === "object" && input !== null ? Object.fromEntries(Object.entries(input).filter(([field]) => !operation(name).in.properties?.[field]?.["x-secret"])) : input)
  /** Looks of the door that only belong to another call. The model never gets what they answer. */
  const isInside = (name: string, input: unknown): boolean => name === "calls.get" || (name === "calls.read" && asksForKeys(input)) || (name === "projects.list" && (input as { limit?: number } | null)?.limit === 50)
  /** What the person sees of it. */
  const seen = (name: string, input: unknown): Step | null => (isInside(name, input) ? null : { call: name, input: clean(name, input) })
  const asksForKeys = (input: unknown): boolean => { const { steps } = (input ?? {}) as { steps?: { call?: string }[] }; return Array.isArray(steps) && steps.length > 0 && steps.every(step => step.call === "calls.get") }
  return {
    did: () => changes + cards, cards: () => cards,
    ledger: () => (done.length + waits.length === 0 ? "In this answer you have changed nothing so far." : [
      "What you did in this answer so far, and nothing else:", ...done.map(line => `- done: ${line}`), ...waits.map(line => `- not done, a card waits for the person's yes: ${line}`),
      "If the person's message asks for something that is not in this list, do it now, before you answer. Do not say of anything else that you did it.",
    ].join("\n")),
    one() {
      const made: Wish[] = [], api: Pick<Api, "call"> = {
        async call(caller, name, input, options) {
          const step = seen(name, input), end = step && o.step(step)
          try { const answer = await call(made, caller, name, input, options); end?.(answer.got !== "problem"); return answer } catch (error) { end?.(false); throw error }
        },
      }
      return { client: clientInside({ api: api as Api, name: () => o.name } as Parameters<typeof clientInside>[0], o.who), cards: made }
    },
  }
}
