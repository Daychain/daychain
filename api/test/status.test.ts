// What `status` says has to be something that works when it is done as it stands there.

import { afterAll, beforeAll, expect, test } from "bun:test"
import type { Client } from "../contract"
import type { CallError } from "../ends"
import type { Output } from "../operations"
import { waitingFor } from "../src/handlers/projects"
import type { At, Kit } from "../src/kit"
import { DEMO, GREETER, startStand, type Inner } from "./stand"

let s: Inner, owner: Client
beforeAll(async () => { s = await startStand({ rest: true, engine: true }); owner = s.as("owner") }, 60_000)
afterAll(() => s.stop())
/** The input that a command in a sentence stands for. */
const typed = (words: string): { project: string; lifts: string[] } | null => { const found = /daychain resume (\S+)((?: --lifts [a-z]+)+)\./.exec(words); return found && { project: found[1]!, lifts: [...found[2]!.matchAll(/--lifts ([a-z]+)/g)].map(([, reason]) => reason!) } }

test("a project that somebody paused goes on with exactly the command that status names", async () => {
  await owner.call("work.pause", { project: GREETER, note: "Lunch" })
  for (const words of [(await owner.call("factory.status", {})).words, (await owner.call("projects.status", { project: GREETER })).words]) expect(typed(words)).toEqual({ project: GREETER, lifts: ["person"] })
  const answer = await owner.any("work.resume", typed((await owner.call("factory.status", {})).words))
  if (answer.got !== "ask") throw new Error(`It is ${answer.got}.`)
  // What I asked for myself and did not go on with is on no other list.
  expect((await owner.call("factory.status", {})).words).toEndWith("One request of your own is still open. See it with: daychain asks:list")
  expect((await owner.call("projects.status", { project: GREETER })).words).toEndWith("daychain asks:list")
  expect((await owner.call("projects.status", { project: DEMO })).words).not.toContain("still open")
  expect((await s.as("member").call("factory.status", {})).words).not.toContain("of your own")
  await s.settle(answer.ask.code)
  expect((await owner.call("projects.get", { project: GREETER })).holds).toEqual([])
  expect((await owner.call("factory.status", {})).words).not.toContain("still open")
})

test("a factory that was put back to a copy waits for an owner, as one thing for all its projects", async () => {
  const hold = (reason: "restored" | "person", since: number) => ({ reason, says: "It is held.", since, liftedBy: "owner" as const }), { projects: [first] } = await owner.call("factory.status", {})
  const kit = { ports: () => [], role: (_: unknown, id: string) => (id === "other" ? "member" : "owner"), asks: { list: () => [] }, brought: () => false } as unknown as Kit, at = { caller: { kind: "person", person: { id: "anna" } }, now: 9 } as unknown as At
  const shop = { ...first!, id: "shop", name: "Garden shop", holds: [hold("restored", 5)] }, blog = { ...shop, id: "blog", name: "Blog", holds: [hold("restored", 4), hold("person", 2)] }, other = { ...shop, id: "other", holds: [hold("person", 1)] }
  expect(await waitingFor(kit, at, [other], true)).toEqual([])
  expect(await waitingFor(kit, at, [shop, blog, other], true)).toEqual([{ kind: "approval", id: "shop", project: null, since: 4, you: true, says: "The factory was put back to an earlier copy, and stands still until an owner has looked at it.", do: "daychain resume --lifts restored --lifts person" }])
  expect(await waitingFor(kit, at, [shop], false)).toMatchObject([{ project: "shop", says: '"Garden shop" was put back to an earlier copy, and stands still until an owner has looked at it.', do: "daychain resume shop --lifts restored" }])
  expect(await waitingFor(kit, at, [{ ...shop, id: "other" }], true)).toMatchObject([{ you: false }])
})

test("a program reads in status which of its requests wait on a person", async () => {
  const mine = await s.programOf("owner", { may: ["run"], role: "owner" }), answer = await s.api.call(mine.caller, "limits.set", { project: GREETER, dayUsd: 900 }, { key: crypto.randomUUID() })
  if (answer.got !== "ask") throw new Error(`It is ${JSON.stringify(answer)}.`)
  const status = await s.api.call(mine.caller, "factory.status", {}, {})
  expect((status as { data: { words: string } }).data.words).toEndWith(`One request of yours waits on a person: ${answer.ask.code}.`)
})

test("a goal without a budget in a project that has no usual one says what is missing, and a trial does not promise an amount", async () => {
  const error = await owner.call("goals.create", { project: GREETER, title: "Greet in French" }).then(() => null, (error: CallError) => error)
  expect(error?.problem).toMatchObject({ code: "wrong", at: "budgetUsd", detail: "This project has no usual budget for a goal, so the call has to name one." })
  const trial = await owner.any("goals.create", { project: GREETER, title: "Greet in French" }, { try: true })
  expect(trial.got === "try" && trial.trial.costs).toContain("does not say how much that is")
})

test("a command for a person names the project when there is more than one, and always when a program passes it on", async () => {
  const owner = s.as("owner"), { items: [question] } = await owner.call("questions.list", { project: DEMO }), typed = `daychain answer ${question!.id} --project ${DEMO}`
  expect((await owner.call("events.wait", { of: question!.id, project: DEMO, seconds: 0 })).words).toContain(typed)
  expect((await owner.call("projects.status", { project: DEMO })).words).toContain(typed)
  const mine = await s.programOf("owner", { may: ["look"], role: "viewer", projects: [DEMO] }), said = await s.api.call(mine.caller, "projects.status", { project: DEMO })
  expect((said as { data: Output<"projects.status"> }).data.words).toContain(typed)
})
