// An example that is refused when somebody sends it as it stands teaches the wrong thing.

import { expect, test } from "bun:test"
import { all, isBuilt, today, type Json } from "../operations"
import { GREETER, startStand } from "./stand"

/** The names of things in the examples are made up, so that they are not there is right. Everything else has to have its reason here. */
const FINE = ["not-found", "not-built", "changed", "gone"], WHY: Record<string, string> = {
  "secrets.set": "It is answered only at the private door. test/rights.test.ts knocks there.",
  "invites.look": "A code cannot stand in an example. It is a secret and counts once.",
}

test("no example is wrong: what is not there may be missing, and nothing else", async () => {
  const s = await startStand({ rest: true, engine: true }), wrong: string[] = []
  const here = (value: Json): Json => (Array.isArray(value) ? value.map(here) : typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).map(([field, inside]) => [field, field === "project" ? GREETER : here(inside)])) : value)
  try {
    for (const [name, it] of all) {
      if (it.at !== "service" || !isBuilt(it) || name in WHY) continue
      const answer = await s.api.call(s.caller("owner"), name, here(today(it.example)), { key: crypto.randomUUID(), ...(it.effect === "changes" ? { try: true } : {}) })
      if (answer.got === "stream") void (answer as unknown as { events: AsyncIterator<unknown> }).events.return?.(undefined)
      const problem = answer.got === "problem" ? answer.problem : answer.got === "try" ? answer.trial.problem : null
      if (problem && !FINE.includes(problem.code) && !/There is no |is not there/.test(problem.detail)) wrong.push(`${name}: ${problem.detail} ${problem.next}`)
    }
  } finally { await s.stop() }
  expect(wrong).toEqual([])
})
