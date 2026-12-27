// What an agent can say, ask and hand over. The author is always the session's
// own actor; a model cannot name another.

import type { Computer, DecisionClass, Finish, Grant, Handoff, Id, Question, ToolResult } from "../contract.ts"
import { CLASSES, PERSON_CLASSES, QUESTION } from "../core/rules.ts"
import { TO_OWNER } from "../plan/text.ts"
import { SAY } from "../talk/tools.ts"
import type { Clock } from "./clock.ts"
import type { Ledger } from "./ledger.ts"
import { bad, Denied, good } from "./result.ts"
import { fault, s } from "./schema.ts"
import type { FactoryTool } from "./server.ts"

const mostQuestions = 2

export type TalkDeps = {
  /** Writes to colleagues. Says why when it was not sent. */
  say(grant: Grant, message: { to: string[]; about: string; text: string; answer: boolean }): ToolResult
  /** Whom this session can write to, in words. Null: it writes to nobody here. */
  reach(grant: Grant): string | null
  /** Answers an engineering question. Never reaches a person. */
  answer(question: { text: string; class: DecisionClass }, grant: Grant): Promise<string>
  /** Puts a question to a person. A refusal says why it was not asked; nobody else answers in that person's place. */
  raise(question: Pick<Question, "class" | "task" | "question" | "advice" | "options" | "at">, grant: Grant): Promise<{ id: Id } | { refused: string }>
}

export function talkTools(deps: TalkDeps, ledger: Ledger, clock: Clock): FactoryTool[] {
  return [
    {
      name: SAY.name,
      hint: SAY.hint,
      hintFor: (grant) => deps.reach(grant) ?? "",
      schema: SAY.schema,
      effect: "write",
      private: true,
      shownTo: (grant) => grant.sayTo !== "none" && deps.reach(grant) !== null,
      async run({ grant }, args) {
        if (grant.sayTo === "none") throw new Denied("This session may not send messages.")
        return deps.say(grant, args as { to: string[]; about: string; text: string; answer: boolean })
      },
    },
    {
      name: "ask",
      hint: "Ask when you cannot decide yourself. Engineering questions are answered at once. A person is only asked about money limits, legal matters, promises to customers, data policy, lowering a protection, a release or the direction, and then you must give your advice and the options.",
      schema: s.object(
        {
          question: s.text("One question, in plain language.", QUESTION.question),
          class: s.one(CLASSES, "What the question is about."),
          advice: s.text("What you would do and why. Needed when a person decides.", QUESTION.advice),
          options: s.list(s.object({ label: s.text(undefined, QUESTION.label), leadsTo: s.text("What happens if this is chosen.", QUESTION.leadsTo) }), QUESTION.options, "Needed when a person decides, at least two."),
        },
        ["question", "class"],
      ),
      effect: "write",
      run: (ctx, args) => ask(deps, ledger, clock, ctx.grant, args as AskArgs),
    },
    {
      name: "finish",
      hint: "End your work and hand it over. Call it exactly once, as the last thing you do. Use status \"blocked\" with the reason when the task cannot be done as described.",
      schema: finishSchema,
      effect: "write",
      checksOwnArguments: true,
      async run({ grant, computer }, args) {
        const log = ledger.of(grant.attempt)
        const wrong = finishFault(args)
        if (wrong === null) {
          // Said here it costs a minute. Found out by the engine afterwards it costs the whole session.
          if (grant.role === "tester" && !log.doubted && provesNothing(args as Finish, log.commands, computer)) {
            log.doubted = true
            return bad(`Not accepted yet: the check passed when you last ran it, so your tests do not show that anything is missing. ${HOLDS} If the product does not do it, your tests miss that: repair them. Then call finish again.`)
          }
          log.end(args as Finish)
          return good("Accepted. Your work is handed over. Stop now.")
        }
        log.faults++
        if (log.faults === 1) return bad(`Not accepted: ${wrong} Correct it and call finish once more.`)
        log.end(null)
        return bad(`Not accepted: ${wrong} The session ends here.`)
      },
    },
  ]
}

/** For whoever wrote tests that pass at once. Also what the engine says when it finds that out by itself. */
export const HOLDS = "If the product does all of this already, hand the tests over with \"holds\": for each agreed behaviour one small change to a file of the product that takes just that behaviour away. The machine makes that change, and your tests have to fail then."

/** Whether a tester says it is done although the project's check held with its tests. */
function provesNothing({ status, holds = [] }: Finish, ran: Handoff["commands"], computer: Computer | null): boolean {
  if (status !== "done" || holds.length || !computer) return false
  // Long arguments are cut in the record.
  const same = (command: string[]) => JSON.stringify(command.map((part) => part.slice(0, 300))), checks = Object.values(computer.recipe.checks).map(same)
  return ran.findLast(({ command }) => checks.includes(same(command)))?.exitCode === 0
}

type AskArgs = { question: string; class: DecisionClass; advice?: string; options?: { label: string; leadsTo: string }[] }

async function ask(deps: TalkDeps, ledger: Ledger, clock: Clock, grant: Grant, { question, class: about, advice, options = [] }: AskArgs): Promise<ToolResult> {
  if (PERSON_CLASSES.includes(about)) {
    if (advice === undefined || options.length < 2) return bad("A person decides this, so give your advice and at least two options with what each leads to.")
    const log = ledger.of(grant.attempt)
    if (log.questions >= mostQuestions) throw new Denied("This session has already asked a person as often as it may. Go on with what is known, or finish as blocked.")
    log.questions++
    const raised = await deps.raise({ class: about, task: grant.task, question, advice, options: options.map((option, index) => ({ key: String.fromCharCode(97 + index), ...option })), at: clock.now() }, grant)
    if ("refused" in raised) return bad(`This was not put to a person: ${raised.refused}`)
    return good(`A person will decide this (question ${raised.id}). Do not wait for the answer. Go on with work that does not depend on it, or finish as blocked.`)
  }
  return good(await deps.answer({ text: question, class: about }, grant))
}

const lines = (what: string) => s.list(s.text(undefined, 1000), 50, what)

const finishSchema = s.object({
  status: s.one(["done", "blocked"]),
  blockedBecause: s.text("Why the task cannot be done as described. Empty when done.", 2000, 0),
  blockedOn: s.one(["task", "tests"], "\"tests\" when the tests that judge the task are wrong, otherwise \"task\". Leave it out when done."),
  holds: s.list(s.object({
    what: s.text("The id of the agreed behaviour, or the acceptance point.", 1000),
    path: s.text("A file of the product, not a test.", 500),
    find: s.text("Text that stands exactly once in it, copied exactly.", 4000),
    put: s.text("What to put there instead, so that the behaviour is gone and the program still runs.", 4000, 0),
  }), 12, "Only when you write tests for something the product does already. Leave it out otherwise."),
  handoff: s.object({
    says: s.text(`One or two sentences to the owner of the product, who does not program: what they or their customers can do or see because of this work, or what is still in the way. ${TO_OWNER} It is all that the owner reads of this, so always give it.`, 400),
    summary: s.text("For the colleague who goes on: what you did, in a few plain sentences.", 4000),
    done: lines("What is finished."),
    notDone: lines("What is left or was not checked. Empty if nothing."),
    issues: s.list(s.object({ severity: s.one(["high", "medium", "low"]), what: s.text(undefined, 1000), suggestion: s.text(undefined, 1000, 0) }), 50, "Problems the next person should know about."),
    files: s.list(s.text(undefined, 500), 200, "Files you changed."),
    next: s.text("What should happen next.", 2000, 0),
  }, ["summary", "done", "notDone", "issues", "files", "next"]),
}, ["status", "blockedBecause", "handoff"])

/** Says what is wrong with an answer to `finish`, or null. */
function finishFault(value: unknown): string | null {
  const wrong = fault(finishSchema, value)
  if (wrong !== null) return wrong
  const { status, blockedBecause } = value as Finish
  if (status === "blocked" && blockedBecause.trim() === "") return "\"blockedBecause\" must say why the work is blocked."
  if (status === "done" && blockedBecause.trim() !== "") return "\"blockedBecause\" must be empty when the status is done."
  return null
}
