// "Mara answered you" is for somebody who left. An app that waits behind others to call its person has a line open, and nobody looks at it.

import { afterAll, afterEach, expect, test } from "bun:test"
import { removeTempDirs } from "../helpers"
import { until } from "../service.harness"
import { stage, type Stage } from "./support"

const open: Stage[] = []
afterEach(async () => { for (const s of open.splice(0)) await s.it.service.stop() })
afterAll(removeTempDirs)

/** Asks Mara and gives her answer, while the app of Anna has its line open. */
async function answered(looks: boolean): Promise<string[]> {
  const s = await stage()
  open.push(s)
  await s.play({ goal: { title: "Customers can change their pickup time" }, task: { id: "T1" } })
  s.it.service.people.presence.came({ device: "s_anna", person: "anna", looks, end: () => {} })
  const sent = await s.say("mara", "How far are you?", { thread: "G1" })
  await s.play({ answer: { text: "The mail goes out with the new time.", asks: [] } })
  await s.when(sent.id, row => row.turns?.[0]?.state === "answered")
  return (await s.ask("notices.list", {})).items.filter(({ about }) => about.kind === "message").map(({ says }) => says)
}

test("a message that comes back at its moment is heard by an app that nobody looks at", async () => {
  let ahead = 0
  const s = await stage({ more: { now: () => Date.now() + ahead } })
  open.push(s)
  s.it.service.people.presence.came({ device: "s_anna", person: "anna", looks: false, end: () => {} })
  const sent = await s.say("everyone", "Look at the prices again.")
  s.told.length = 0
  await s.ask("messages.remind", { project: s.shop, message: sent.id, when: Date.now() + 60_000 })
  ahead = 61_000
  await until(async () => (await s.ask("notices.list", {})).items.some(({ says }) => says.startsWith("You wanted to come back to a message")))
  expect(s.told).toContainEqual(expect.objectContaining({ type: "message.changed", id: sent.id, says: "You wanted to hear of it.", only: { people: ["anna"], program: null, closed: true } }))
}, 20_000)

test("whoever looks at the room is not called about the answer", async () => expect(await answered(true)).toEqual([]), 20_000)
test("whoever left is called, although the app keeps its line open", async () => expect(await answered(false)).toEqual([expect.stringMatching(/^Mara answered you in "Garden shop"/)]), 20_000)
