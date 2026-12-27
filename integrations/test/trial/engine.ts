// One project's engine for a trial: the real engine on a throwaway repository, with models that play a part. It costs nothing and needs no network.
// The service starts it in the place of its own, with the same words. Of these it needs only `--socket`. It ends when its input does.

import { join } from "node:path"
import { serve } from "../../../engine/src/serve"
import { ASSERTIONS, FACTS, GOOD, fastClock, honestUser, taskDraft, world, type Seat } from "../../../engine/test/engine/support"

/** What the program learns to say, by a word in the wish of the person. The first is for a wish with none of these words. */
const PARTS: Record<string, { say: string; about: string; ask?: { question: string; advice: string; options: { label: string; leadsTo: string }[] } }> = {
  thanks: { say: "Thank you, Ana", about: "thanks a person" },
  evening: { say: "Good evening, Ana", about: "greets a person in the evening", ask: { question: "From what time on is it evening?", advice: "18:00, because most shops use it.", options: [{ label: "From 17:00", leadsTo: "People are greeted with \"Good evening\" from 17:00 on." }, { label: "From 18:00", leadsTo: "People are greeted with \"Good evening\" from 18:00 on." }] } },
  morning: { say: "Good morning, Ana", about: "greets a person in the morning" },
  birthday: { say: "Happy birthday, Ana", about: "congratulates a person" },
}
/** How the program is started, and the line it then prints. A goal needs at least four behaviours. */
const WAYS = (part: string, say: string): [key: string, start: string, line: string][] => [
  [part, `with the word "${part}" and the name Ana`, say], ["nobody", `with the word "${part}" and no name`, say.replace("Ana", "stranger")],
  ["two", `with the word "${part}" and the names Ana and Ben`, say.replace("Ana", "Ana and Ben")], ["other", `with the word "${part}" and the name Ben`, say.replace("Ana", "Ben")],
]
const idOf = (part: string, i: number): string => `VAL-${part.toUpperCase()}-00${i + 1}`
for (const [part, { say }] of Object.entries(PARTS)) for (const [i, [key, , line]] of WAYS(part, say).entries()) FACTS[idOf(part, i)] = [`src/${part}.txt`, key, line]
const socket = process.argv[process.argv.indexOf("--socket") + 1]
if (!socket || !process.argv.includes("--socket")) throw new Error("Usage: bun engine.ts --socket <file>")

/** A model needs a moment, and an outside agent has to be able to see something at work. */
const PACE_MS = Number(process.env["TRIAL_PACE_MS"] ?? 1_500)
let first = true
const think = <T>(work: (seat: Seat) => T) => async (seat: Seat): Promise<Awaited<T>> => { if (!first) await Bun.sleep(PACE_MS); return await work(seat) }
/** Which part a goal is about. The goal that is there from the beginning builds what the tests of the engine build. */
function partOf(seat: Seat): string | null {
  const { read } = it.engine, attempt = read.attempt(seat.spec.attempt)!, goal = attempt.goal ? read.goal(attempt.goal) : null
  if (!goal || goal.id === "G1") return null
  const words = `${goal.title} ${goal.body}`.toLowerCase()
  return Object.keys(PARTS).find(part => words.includes(part)) ?? "thanks"
}
const own = (part: string) => WAYS(part, PARTS[part]!.say).map(([, start, line], i) => ({ ...ASSERTIONS[0]!, id: idOf(part, i), title: `Says ${line}`, behaviour: `A person starts the program ${start}, and sees the line "${line}" with exit code 0.` }))

const it = await world({
  profile: "autonomy: { plan: auto, change: auto, merge: ask }", options: {
    clock: fastClock(Date.now(), 1),
    // In the tests of the engine every trial of the product is in 1970.
    userTest: async order => { const startedAt = Date.now(); return { ...await honestUser(join(it.bench.dir, "computers"))(order), startedAt, endedAt: Date.now() } },
  },
  cast: {
    contract: think(seat => { const part = partOf(seat); return part ? { assumptions: [], assertions: own(part) } : GOOD.contract(seat) }),
    checker: think(seat => { const part = partOf(seat); return part ? { assertions: own(part).map(({ id }) => ({ id, test: "Start the program and compare the line it prints.", needs: [], testable: true, problem: "" })), missing: [] } : GOOD.checker(seat) }),
    plan: think(seat => { const part = partOf(seat); return part ? { tasks: [taskDraft(part, { title: `Teach the program a sentence that ${PARTS[part]!.about}`, fulfils: own(part).map(({ id }) => id) })] } : GOOD.plan(seat) }),
    async coder(seat) {
      if (!first) await Bun.sleep(PACE_MS * 2)
      const part = partOf(seat), ask = part && PARTS[part]!.ask
      if (ask && seat.nth === 1) await seat.call("ask", { ...ask, class: "direction" })
      await GOOD.coder(seat)
    },
    tester: think(GOOD.tester), reviewer: think(GOOD.reviewer), whole: think(GOOD.whole),
  },
})
// As in the factory that `daychain init` writes: a goal without a budget of its own gets this one.
Object.assign(it.options.profile.budgets, { goalUsd: 20 })
const served = await serve(it.engine, { socket, clock: it.options.clock! })

// Something that is finished already, so that there is a past to look at. A person said yes to its merges.
const goal = await it.goal()
for (; !["done", "done_with_exceptions", "failed", "canceled"].includes(it.engine.read.goal(goal)!.state); await Bun.sleep(20)) {
  for (const { id, options } of it.engine.read.questions()) await it.engine.run({ kind: "question.answer", question: id, option: options.find(({ key }) => key === "yes")?.key ?? null, text: "" }, "person:ana")
}
first = false

let ending = false
const end = async (): Promise<void> => { if (ending) return; ending = true; await served.stop(); await it.close(); process.exit(0) }
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => void end())
// The first line has the keys, which nobody here needs. When it ends, the service is gone.
for await (const _ of Bun.stdin.stream()) { /* Nothing to do with them. */ }
await end()
