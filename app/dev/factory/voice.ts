// The played voice of a made-up factory, for the conversations. It uses the same tools as a model, so its steps are there
// to be seen. What it says it takes from the factory of this moment.

import { scriptedProvider } from "../../../engine/src/harness/scripted"
import { systemClock } from "../../../engine/src/tools/clock"

export type Facts = { goals: { title: string; state: string; tasks: { all: number; done: number } }[]; questions: { title: string }[] }

/** About as fast as a model writes. */
const PIECE_MS = 35
const WISH = /\b(want|make|build|add|should|wish)\b/i

export const voice = ({ project, facts }: { project: () => string; facts: () => Promise<Facts> }) =>
  scriptedProvider(async (actor) => {
    const message = /<message[^>]*>\n([\s\S]*)\n<\/message>$/.exec(actor.spec.brief)?.[1]?.trim() ?? ""
    await actor.call("status", { project: project() })
    let words: string
    if (WISH.test(message)) {
      const title = message.replace(/[.!?]+$/, "").slice(0, 80)
      const { ok } = await actor.call("change", { call: "goals.create", input: { project: project(), title, text: message } })
      words = ok ? "I wrote it down as you said it. Next I plan it, and before anything is built you see what will be true when it is done." : "I could not write that down. Say it to me once more in a moment."
    } else words = howItStands(await facts())
    for (const word of words.split(/(?<= )/)) {
      if (actor.signal.aborted) return
      actor.say(word)
      await Bun.sleep(PIECE_MS)
    }
    actor.usage({ fresh: 6_000, output: 180, cost: 0.02 })
  }, systemClock())

function howItStands({ goals, questions }: Facts): string {
  if (!goals.length) return "Nothing was wished for yet. Tell me what you would like to have, in your own words."
  const works = goals.filter(({ state }) => state === "running")
  const lines = works.map(({ title, tasks }) => `- **${title}**: ${tasks.done} of ${tasks.all} parts are done.`)
  const waits = questions.length ? `\n\n${questions.length === 1 ? "One question waits" : `${questions.length} questions wait`} for you. The first is: ${questions[0]!.title}` : "\n\nNothing waits for you."
  return `${works.length ? `We work on this now:\n\n${lines.join("\n")}` : "Nobody works at the moment."}${waits}`
}
