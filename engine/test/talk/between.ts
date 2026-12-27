// Colleagues who do not agree, for a whole engine: the first reviewer of T1 finds something that is not so, the maker objects, the judge asks
// for another look, and the other judge accepts. `at` is told where it is, so that a test can stop there.

import type { Actor } from "../../src/harness/scripted"
import { type Cast, finish, GOOD, rightCode, type Seat } from "../engine/support"

export const POINTS = ["letter", "object", "look", "again"] as const
export type Point = (typeof POINTS)[number]
export const LOOKS = "judges: same-model\nlimits: { slots: 1 }\n"
const line = (text: string, over: Record<string, unknown> = {}): string => JSON.stringify({ about: "A stranger is not greeted", text, answer: false, ...over })

/** Right as well, and not the same as what was sent back: that cannot come back as it was. */
export async function differently(seat: Seat): Promise<void> {
  const [path, content] = rightCode(seat.spec_!)
  await seat.call("write", { path, content: `${content}again = ${seat.spec.attempt}\n` })
  await finish(seat, "I went over it once more.")
}

export function disagree(at: (point: Point) => Promise<void> | void): { cast: Partial<Cast>; short(it: Actor): Promise<void> } {
  return {
    async short(it) {
      if (it.spec.brief.includes("# What was settled")) { await at("letter"); return it.say(line("The stranger gets nothing. Begin there.")) }
      await at("object")
      it.say(line("You are right, I read past it.", { look_again: true }))
    },
    cast: {
      async coder(seat) {
        const id = seat.task === "T1" ? /- (F\d+), major, open/.exec(seat.spec.brief)?.[1] : undefined
        if (!id) return GOOD.coder(seat)
        const { text } = await seat.call("object", { finding: id, text: "The second line greets the stranger." })
        if (!text.includes("Another judge looks at it") && !text.includes("agreed on already")) return differently(seat)
        await at("look")
        await finish(seat, "I changed nothing, because the line is there.")
      },
      async reviewer(seat: Seat) {
        if (seat.task !== "T1") return GOOD.reviewer(seat)
        const id = /"id":"(F\d+)"/.exec(seat.spec.brief.split("# Open findings")[1] ?? "")?.[1]
        if (!id) return { verdict: "refuse", why: "One thing is missing.", earlier: [], findings: [{ severity: "major", where: "src/greet.txt:1", what: "The greeting for a stranger is not there.", example: "Start the program without a name. Nothing is printed, and it should greet the stranger.", assertion: null }] }
        await at("again")
        return { verdict: "accept", why: "The second line greets the stranger.", earlier: [{ id, state: "fixed", why: "The line is there." }], findings: [] }
      },
    },
  }
}
