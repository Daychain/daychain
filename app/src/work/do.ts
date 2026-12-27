// One change for several things that somebody chose. They go out one after the other, because the second can depend on the
// first, and it is said once at the end what became of them.

import { callsOf, wordsOf, type ChangeName, type Input } from "../calls"
import { canOf, type Can } from "../calls/can"
import type { Name, Output, Problem } from "../calls"
import { nameIn } from "../ask/name"
import { say } from "../ui"
import type { Entry } from "./entries"

/** Whether it can be done with every one of them. One that cannot takes the button away from all: half of a choice is no answer. */
export function canAll(name: Name, entries: readonly Entry[]): boolean {
  const can = entries.map(({ factory, project }): Can => {
    const { reads, status } = callsOf(factory)
    const it = reads.get("factory.status", {})
    const own = it.data?.projects.find(({ id }) => id === project.id)
    return canOf(name, status.get(), reads.get("me.get", {}), own ? { is: "there", data: own as Output<"projects.get"> } as never : null)
  })
  return can.length > 0 && can.every((each) => each === "yes")
}

/** Why it was not done, or null when it was. */
async function one<N extends ChangeName>(name: N, { factory }: Entry, input: Input<N>, says: string): Promise<Problem | null> {
  let heard = await callsOf(factory).change(name, input, { says })
  if (heard.got === "unsure") heard = await heard.end
  const end = heard.got === "ask" ? await heard.end : heard
  return end.got === "data" || end.got === "job" ? null : (end as { why: Problem }).why
}

/** `done` is the sentence for how many: "2 tasks are done first now." */
export async function doAll<N extends ChangeName>(name: N, entries: readonly Entry[], input: (entry: Entry) => Input<N>, says: string, done: (count: number) => string): Promise<void> {
  const failed: { entry: Entry; why: Problem }[] = []
  for (const entry of entries) {
    const why = await one(name, entry, input(entry), says)
    if (why) failed.push({ entry, why })
  }
  const [first] = failed
  const worked = entries.length - failed.length
  if (!first) return say(done(worked))
  const { what, now } = wordsOf(first.why, nameIn(first.entry.factory, callsOf(first.entry.factory).reads.get("factory.status", {}).data?.name))
  say([worked ? done(worked) : "", `${failed.length === 1 ? `“${first.entry.title}” was not changed.` : `${failed.length} were not changed.`} ${what} ${now}`].filter(Boolean).join(" ").trim())
}
