// The answers that were given in this window, for as long as they stand where their question was. They are kept outside the
// view, so one that is on its way is not lost when somebody opens another tab for a moment.

import { useCallback } from "react"
import { callsOf, fateOf, wordsOf, type Ask, type Heard, type Output, type Problem, type Said, type Sent } from "../calls"
import type { Factory } from "../factory"
import { createStore, own, useStore, type Store } from "../store"
import type { Question } from "./classes"
import { nameIn } from "./name"
import { lookNow } from "./now"
import { ASK } from "./words"

export type Reply = { option: string | null; text: string }
/** How far an answer got, as the factory says it. */
export type Far = NonNullable<Question["answered"]>["state"]

export type Given = {
  question: Question
  /** What was answered, as it stands in the record. */
  words: string
  /** What follows from it, from the option that was chosen. */
  then: string
  /** Null: you. "" when nobody knows who it was. */
  by: string | null
  /** `sending` and `asks` still look like a question. `asks`: a proof that it is you comes first, and until then nothing is answered. */
  is: "sending" | "asks" | "unsure" | "saved" | "gone"
  /** For `saved`: as it was when the factory took it. */
  far: Far | null
  /** For `asks`: what the yes is to. */
  ask: Ask | null
  /** It was sent from this window. */
  here: boolean
}
/** It is not answered yet, whatever was pressed. */
export const isOnItsWay = (given: Given | null | undefined): boolean => given?.is === "sending" || given?.is === "asks"

const all = new WeakMap<Factory, Store<Record<string, Given>>>()
export function givenOf(factory: Factory): Store<Record<string, Given>> {
  let store = all.get(factory)
  if (!store) all.set(factory, (store = createStore<Record<string, Given>>({})))
  return store
}

export const keyOf = ({ project, id }: Pick<Question, "project" | "id">): string => `${project}/${id}`
/**
 * One question can have two names: its own, and a long one that also says its project and its round. A running engine gives the first, a project
 * that is read from the store gives the second, and a message has always the second. `asked` is what a message or a link calls it.
 */
export const isAbout = ({ project, id }: Pick<Question, "project" | "id">, asked: string): boolean => asked === id || asked.startsWith(`${project}:q:${id}:`) || id.startsWith(`${project}:q:${asked}:`)
const put = (factory: Factory, of: Question, given: Given | null): void =>
  givenOf(factory).set(({ [keyOf(of)]: _, ...rest }) => (given ? { ...rest, [keyOf(of)]: given } : rest))

/** It was looked at, and the next one may take its place. */
export const forget = (factory: Factory, of: Question): void => put(factory, of, null)

/** Why an answer did not go out, or the question as it is now. Null: it is on its way, and the store says how far. */
export type Back = { is: "changed"; now: Question } | { is: "no"; why: Said } | null

/** It was answered somewhere else, or taken back. The question stays where it is and says so. */
export async function settledElsewhere(factory: Factory, of: Question): Promise<void> {
  if (own(givenOf(factory).get(), keyOf(of))) return
  const gone: Given = { question: of, words: "", then: "", by: "", is: "gone", far: null, ask: null, here: false }
  put(factory, of, gone)
  const found = await lookNow(factory, of)
  const answered = found === "unknown" ? null : found.question?.answered
  if (!answered || own(givenOf(factory).get(), keyOf(of)) !== gone) return
  const mine = answered.by.id === callsOf(factory).reads.get("me.get", {}).data?.person?.id
  put(factory, of, { ...gone, words: answered.words, then: of.options.find(({ id }) => id === answered.option)?.leadsTo ?? "", by: mine ? null : answered.by.name, is: "saved", far: answered.state })
}

type Outcome = { is: "changed"; now: Question } | { is: "gone" } | { is: "no"; why: Said }

/** What the no of the factory means for the one question it is about. */
async function refused(factory: Factory, of: Question, why: Problem): Promise<Outcome> {
  if (why.code === "not-done") return { is: "no", why: fateOf({ says: "your answer", is: "not" }) }
  if (!["changed", "settled", "not-found", "gone"].includes(why.code)) return { is: "no", why: why.code.startsWith("ask-") ? ASK.noProof : wordsOf(why, nameIn(factory)) }
  const now = await lookNow(factory, of)
  if (now === "unknown") return { is: "no", why: wordsOf(why, nameIn(factory)) }
  if (now.gone || !now.question) return { is: "gone" }
  if (now.question.seen !== of.seen) return { is: "changed", now: now.question }
  // It is open, and nothing of it changed. So the factory cannot take an answer to it at the moment.
  return { is: "no", why: ASK.notTaken }
}

export async function give(factory: Factory, of: Question, reply: Reply): Promise<Back> {
  // One answer to one question, however often and from how many panes it is pressed.
  if (own(givenOf(factory).get(), keyOf(of))) return null
  const option = of.options.find(({ id }) => id === reply.option)
  const words = [option?.label, reply.text].filter(Boolean).join(": ")
  const mine: Given = { question: of, words, then: option?.leadsTo ?? "", by: null, is: "sending", far: null, ask: null, here: true }
  put(factory, of, mine)
  const input = { project: of.project, question: of.id, seen: of.seen, ...(option ? { option: option.id } : {}), ...(reply.text ? { text: reply.text } : {}) }

  const end = async (heard: Heard<Output<"questions.answer">> | Sent<Output<"questions.answer">>): Promise<Back> => {
    switch (heard.got) {
      case "unsure":
        put(factory, of, { ...mine, is: "unsure" })
        return end(await heard.end)
      case "ask":
        put(factory, of, { ...mine, is: "asks", ask: heard.ask })
        return end(await heard.end)
      case "data": {
        const answered = heard.data?.answered
        put(factory, of, { ...mine, words: answered?.words || words, is: "saved", far: answered?.state ?? "saved" })
        return null
      }
      // The catalogue knows no long work behind an answer.
      case "job":
        put(factory, of, { ...mine, is: "saved", far: "saved" })
        return null
    }
    const back: Outcome = heard.got === "lost" ? { is: "no", why: wordsOf(heard.why, nameIn(factory)) } : await refused(factory, of, heard.why)
    put(factory, of, null)
    if (back.is !== "gone") return back
    await settledElsewhere(factory, of)
    return null
  }
  return end(await callsOf(factory).change("questions.answer", input, { says: "your answer" }))
}

export function useGiven(factory: Factory, of: Question): { given: Given | null; send: (reply: Reply) => Promise<Back> } {
  const given = useStore(givenOf(factory), (kept) => own(kept, keyOf(of)) ?? null)
  return { given, send: useCallback((reply: Reply) => give(factory, of, reply), [factory, of]) }
}
