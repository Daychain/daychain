// Shows a change to files, asks, and makes it as a whole.

import type { Change, Resolution, Where } from "../../factory/src/contract"
import { back, createQuestions, type Questions, Stopped } from "./ask"
import { type Context, type Outcome, valueOf } from "./context"
import { count, kindOf, listFiles, showFiles, showProblems, summary } from "./show"
import { codes, Trouble } from "./trouble"

/** Whoever stops the command while files are written waits until they are all there. */
export async function apply(context: Context, where: Where, change: Change): Promise<Resolution> {
  const wait = (): void => {}, end = (): never => process.exit(143)
  process.on("SIGINT", wait).on("SIGTERM", end).on("SIGHUP", end)
  try { return valueOf(await context.factory.apply(where, change), "The files were not written, and nothing has changed.") } finally { process.off("SIGINT", wait).off("SIGTERM", end).off("SIGHUP", end) }
}

/** For a program that asked what would happen. */
export const onlyShown = { code: codes.needsYes, error: { message: "Nothing was changed yet.", next: "Run the same command with --yes to do what is shown." } }

const filesOf = (change: Change) => change.files.map(file => ({ path: file.path, is: kindOf(file) }))

/** For every command that writes. Without a yes nothing is written, and the outcome says what would be. */
export async function propose(context: Context, where: Where, change: Change, done: string): Promise<Outcome & { data: object }> {
  const { terminal, flags } = context, contents = { says: change.says, files: change.files.map(file => ({ path: file.path, is: kindOf(file), content: typeof file.content === "string" ? file.content : null })) }
  if (!change.files.length) {
    for (const line of change.says.length ? change.says : ["There is nothing to change."]) terminal.say(line)
    return { data: { written: false, ...contents } }
  }
  for (const line of change.says) terminal.say(line)
  terminal.say()
  for (const line of listFiles(terminal, change)) terminal.say(line)
  terminal.say()
  if (!flags.yes) {
    if (flags.json) return { ...onlyShown, data: { written: false, ...contents } }
    if (!terminal.interactive) throw new Trouble("Nothing was written, because nobody is here to say yes.", "Look at the list above and run the same command with --yes.", codes.needsYes)
    const questions = createQuestions(terminal)
    try { if (!await agree(context, questions, where, change)) throw new Stopped() } finally { questions.close() }
  }
  const resolution = await apply(context, where, change)
  terminal.say(done)
  afterwards(context, resolution)
  return { data: { written: true, says: change.says, files: filesOf(change), state: resolution.state, waiting: resolution.asks, problems: resolution.problems } }
}

/** Asks until it is clear. Null when the person wants to go back. */
export async function agree({ terminal }: Context, questions: Questions, where: Where, change: Change): Promise<true | null> {
  for (;;) {
    const answer = await questions.pick({ title: `Write ${count(change.files.length, "file")}?`, choices: [{ label: "Yes, write them", value: "yes" }, { label: "Show me first what is in them", value: "show" }, { label: "No, leave everything as it is", value: "no" }] })
    if (answer === "yes") return true
    if (answer === back) return null
    if (answer === "no") throw new Stopped()
    questions.print(() => showFiles(terminal, where, change))
  }
}

/** What the factory needs now that its files are different. After setting up that is everything there is to say about them. */
export function afterwards({ terminal }: Context, { state, problems, asks }: Resolution, all = false): void {
  const told = all ? problems : problems.filter(problem => problem.level === "error" || problem.level === "refused")
  if (told.length) { terminal.say(); showProblems(terminal, told); terminal.say() }
  if (state === "broken" || state === "refused") terminal.say(`The factory cannot start like this. ${summary(told)} Run daychain check after you have changed something.`)
  if (state === "ready") terminal.say("Nothing waits for your yes, so it counts from now on.")
  if (state === "waiting") terminal.say(`${count(asks.length, "protected setting")} ${asks.length === 1 ? "waits" : "wait"} for the owner's yes. See ${asks.length === 1 ? "it" : "them"} with daychain trust.`)
}
