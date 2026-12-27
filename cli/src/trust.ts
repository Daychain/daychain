// The owner's yes. It is only ever typed by hand at a real terminal: no flag
// gives it, and without a person it stays open.

import { randomInt } from "node:crypto"
import { userInfo } from "node:os"
import type { Principal, Resolution, Where } from "../../factory/src/contract"
import { back, createQuestions, type Questions } from "./ask"
import { type Context, type Outcome, valueOf, whereOf } from "./context"
import { count, showAsks, showProblems } from "./show"
import { codes, Trouble } from "./trouble"

const owner = (): Principal => `person:${userInfo().username.replace(/[^\w.@-]/g, "-").slice(0, 100)}`

export async function trust(context: Context): Promise<Outcome> {
  const { factory, terminal, flags, options } = context, where = whereOf(context)
  if (options["withdraw"]) return withdraw(context, where)

  const resolution = await factory.resolve(where), { asks, state } = resolution
  const data = { state, waiting: asks, approval: resolution.approval }
  if (state === "ready") {
    terminal.say("Nothing waits for your yes. The factory works with what its files say now.")
    return { data }
  }
  if (state !== "waiting") {
    showProblems(terminal, resolution.problems.filter(problem => problem.level === "error" || problem.level === "refused"))
    throw new Trouble("There is nothing to agree to yet, because the factory cannot start as it is.", "Correct what is named above, then run daychain check.", codes.failed, flags.json ? resolution.problems : [])
  }
  if (flags.json || flags.yes || !terminal.interactive) {
    if (!flags.json) show(context, resolution)
    terminal.say()
    const message = `${count(asks.length, "protected setting")} ${asks.length === 1 ? "waits" : "wait"} for a yes that only the owner can give, by hand.`, next = "Run daychain trust in a terminal, without --yes."
    terminal.say(`${message} ${next}`)
    return { code: codes.needsYes, data, error: { message, next } }
  }
  const questions = createQuestions(terminal)
  try { return { data: { ...data, approved: await ask(context, questions, where, resolution) } } } finally { questions.close() }
}

/** Shows the protected settings and asks for the code. False when the person leaves it for later. */
export async function ask(context: Context, questions: Questions, where: Where, resolution: Resolution): Promise<boolean> {
  const { factory, terminal } = context, code = String(randomInt(1000, 10_000))
  questions.answered = []
  questions.print(() => show(context, resolution))
  const said = await questions.line({
    title: "Do you agree?", about: `Type ${code} to say yes. Leave it empty to decide later: nothing starts until you do.`,
    check: text => (text === "" || text === code ? null : `That is not the code. Type ${code}, or leave it empty.`),
  })
  if (said === back || said === "") {
    questions.print(() => terminal.say("Left open. Come back to it with daychain trust."))
    return false
  }
  valueOf(await factory.approve(where, { digest: resolution.toApprove!, by: owner(), via: "terminal" }), "Your yes was not recorded.", "Run daychain trust again to see what the files say now.")
  questions.print(() => terminal.say("Recorded. From now on only a change that weakens one of these asks again."))
  return true
}

function show({ factory, terminal, options }: Context, resolution: Resolution): void {
  const { asks } = resolution, first = asks.every(item => item.why === "first"), whole = options["all"] === true
  terminal.say(first ? "These settings protect you. This is how they stand. After your yes, making one weaker needs a new yes; making one stricter never does." : "This is different from what you agreed to before.")
  terminal.say()
  showAsks(terminal, resolution, factory.protections, whole)
  if (!whole && asks.some(ask => ask.why === "first")) {
    terminal.say()
    terminal.say("daychain trust --all shows every line of it.")
  }
}

async function withdraw(context: Context, where: Where): Promise<Outcome> {
  if (!(await context.factory.resolve(where)).approval) {
    context.terminal.say("There is no yes to take back.")
    return { data: { withdrawn: false } }
  }
  await context.factory.withdraw(where)
  context.terminal.say("Your yes is taken back. No new step starts until you agree again with daychain trust.")
  return { data: { withdrawn: true } }
}
