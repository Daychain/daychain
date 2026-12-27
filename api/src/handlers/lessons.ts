// What the factory learned from its own mistakes. The engine finds them, words them and compares, and says for which one a program needs a person.

import type { Output } from "../../operations"
import type { At, MakeOwns } from "../kit"
import { refuse } from "../refuse"
import { count, quote, whole } from "../words"
import { act, byEngine, named, read, will } from "./shared"

type Lesson = Output<"lessons.adopt">
export const lessonOwns: MakeOwns = kit => {
  async function all(at: At): Promise<Lesson[]> {
    const port = kit.port(at), found: Lesson[] = []
    for (let after: string | undefined; ;) { const part = await port.read("lessons.list", { project: port.id, limit: 200, ...(after ? { after } : {}) }, at.signal); found.push(...part.items); if (!part.next) return found; after = part.next }
  }
  const one = async (at: At, id: string): Promise<Lesson> => (await all(at)).find(lesson => lesson.id === id) ?? refuse("not-found", "There is no such lesson in this project.", { at: "lesson" })
  const drafts = async (at: At): Promise<Output<"lessons.propose">> => ({ items: (await all(at)).filter(lesson => lesson.state === "draft"), next: null, mark: null })
  return {
    "lessons.list": read(kit, "lessons.list"),
    "lessons.propose": {
      async run(input, at) { await act(kit.port(at), "lessons.propose", input, at); return drafts(at) },
      async would(_, at) { return will(`Looks through the last 90 days of ${await named(kit.port(at), at.signal)} for mistakes that came again, and writes down a lesson for each. No agent is told before somebody takes it over.`) },
    },
    "lessons.measure": {
      async run(input, at) { await act(kit.port(at), "lessons.measure", input, at); return { items: (await all(at)).filter(lesson => lesson.measured !== null), next: null, mark: null } },
      async would(_, at) { return will(`Compares the work before and after ${count((await all(at)).filter(lesson => lesson.state === "current").length, "lesson")} in ${await named(kit.port(at), at.signal)}. One that changed nothing is not told any more, except where a person took it over.`) },
    },
    "lessons.adopt": {
      // Twice is the same as once, and the engine takes over only what waits.
      async run(input, at) { if ((await one(at, input.lesson)).state !== "current") await act(kit.port(at), "lessons.adopt", input, at); return one(at, input.lesson) },
      async would(input, at) {
        const lesson = await one(at, input.lesson)
        return will([`Tells every agent in ${await named(kit.port(at), at.signal)} from then on: ${whole(lesson.title)}`, `Its text: ${whole(lesson.body)}`, ...(lesson.times ? [`It is about a mistake that was seen ${count(lesson.times, "time")}${lesson.reason ? `, the last time as ${quote(lesson.reason, 300)}` : ""}.`] : [])])
      },
      decides: byEngine(kit, "lessons.adopt"),
    },
    "lessons.retire": {
      async run(input, at) { if ((await one(at, input.lesson)).state !== "retired") await act(kit.port(at), "lessons.retire", input, at); return one(at, input.lesson) },
      async would(input, at) { return will(`No agent in ${await named(kit.port(at), at.signal)} is told this any more: ${quote((await one(at, input.lesson)).title, 300)}. It stays readable.`) },
    },
  }
}
