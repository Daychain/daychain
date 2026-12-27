// What somebody does about a question besides answering it: another answer than
// the one that was given, and taking back a question that nobody needs any more.

import type { ActionResult, EngineAction, Id, Principal, Question } from "../contract"
import { done, onlyPerson, refuse } from "./flow"
import { CLOSED, noteOf, type Hands, type Later } from "./hands"
import { isText, sameActor, whoIs } from "./rules"

type Of<K extends EngineAction["kind"]> = Extract<EngineAction, { kind: K }>
/** Passes an answer on to whoever works by it: see kernel.ts. `before` is what was answered first. */
export type Decided = (question: Question, answer: string, actor: Principal, later: Later, before?: string) => void

/** What whoever asked does without an answer. What only a person may decide is not decided by an agent because nobody wanted to. */
export const without = ({ class: about }: Pick<Question, "class">): string =>
  about === "direction" ? "Choose what an experienced engineer would choose, and say in your handoff what you chose." : "Take a way that does not need it, and say in your handoff what you left out because of that."

export function createAnswers({ store, tell }: Hands, { decided, send }: { decided: Decided; send(attempt: number, text: string): Promise<void> }) {
  /** Why a program does not decide this, or null. It answers for the work that it began itself, and there only what is about the way to go. */
  function notTheirs(question: Question, actor: Principal): ActionResult | null {
    if (whoIs(actor) !== "program") return null
    if (question.class !== "direction") return onlyPerson("Only a person answers this. It is about more than the way to go.")
    const about = question.goal ?? (question.task && store.task(question.task)?.goal)
    return about && sameActor(store.goal(about)!.by, actor) ? null : onlyPerson("Only a person answers this. It belongs to work that this program did not begin.")
  }
  const find = (id: unknown): Question | null => (isText(id, 60) ? store.question(id) : null)
  const over = (piece: Id): boolean => { const task = piece.startsWith("T") ? store.task(piece) : null; return task ? task.status === "done" || task.status === "canceled" : CLOSED.includes(store.goal(piece)!.state) }

  function correct({ question: id, option: key, text }: Of<"question.correct">, actor: Principal, later: Later): ActionResult {
    const question = find(id), said = noteOf(text)
    if (!question) return refuse(`There is no question ${String(id)}.`)
    if (question.state !== "answered") return refuse(question.state === "open" ? `Nobody answered ${question.id} yet. Answer it.` : `${question.id} was withdrawn, so there is no answer to change.`)
    // Such an answer was a command, and that is done. Another one undoes it: a limit, an approval or a plan has its own.
    if (question.options.some(item => store.effect(question.id, item.key))) return refuse(`The answer to ${question.id} was carried out at once, so it cannot be another one now. Change what it was about instead.`)
    const option = question.options.find(item => item.key === key)
    if (key !== null && !option) return refuse(`Choose one of: ${question.options.map(item => item.key).join(", ")}.`)
    const now = [option?.label, said].filter(Boolean).join(". "), before = question.answer ?? "", piece = question.task ?? question.goal
    if (!now) return refuse("The answer is empty.")
    if (now === before) return done(`That is the answer to ${question.id} already.`, question.id)
    if (piece !== null && over(piece)) return refuse(`${piece} is over, and it was made by the first answer. Say in a new goal what has to be different.`)
    if (piece !== null && store.begunSince(piece, store.settledAt(question.id) ?? question.at)) return refuse(`Work on ${piece} went on with the first answer. ${question.task ? `Send its change back with what is different now, or change what ${piece} asks for.` : `Change ${piece} itself, or what was agreed for it.`}`)
    store.closeQuestion(question.id, "answered", now, true)
    decided(question, now, actor, later, before)
    return done("The answer is changed. Nobody had begun anything with the first one.", question.id)
  }

  function withdraw({ question: id, note }: Of<"question.withdraw">, actor: Principal, later: Later): ActionResult {
    const question = find(id), why = noteOf(note)
    if (!question) return refuse(`There is no question ${String(id)}.`)
    if (question.state !== "open") return question.state === "withdrawn" ? done(`Nobody needs an answer to ${question.id} any more.`, question.id) : refuse(`${question.id} is answered already.`)
    const no = notTheirs(question, actor)
    if (no) return no
    const carried = question.options.filter(item => store.effect(question.id, item.key))
    // Every way leads somewhere, so without an answer the work would wait for ever.
    if (carried.length && carried.length === question.options.length) return refuse(`Work waits for this answer, so ${question.id} cannot be taken back. Choose one of: ${question.options.map(item => item.key).join(", ")}.`)
    store.closeQuestion(question.id, "withdrawn", why || "It is not needed any more.")
    store.addDecision({ class: question.class, by: actor, summary: `Took a question back: ${question.question}`, why: why || "It is not needed any more.", task: question.task })
    if (carried.length || !question.task) return done(carried.length ? `${question.id} is taken back. Everything stays as it is.` : `${question.id} is taken back.`, question.id)
    // The one who asked may wait for it in the middle of its work, or the next one reads it with the task.
    const news = `Nobody answers "${question.question}" any more.${why ? ` ${why}` : ""} ${without(question)}`, attempt = store.leaseOf(question.task)?.attempt
    tell(actor, question.task, news)
    if (attempt) later.push(() => send(attempt, news))
    return done(`${question.id} is taken back. Whoever works on ${question.task} ${question.class === "direction" ? "chooses, and says what" : "takes a way that does not need it"}.`, question.id)
  }

  return { notTheirs, correct, withdraw }
}
