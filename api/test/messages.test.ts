// The examples of a room fit the forms, and show every state that the forms have.

import { expect, test } from "bun:test"
import { searchHandlers } from "../../server/src/search"
import { fakeClient } from "../fake"
import { fault, operation, type Name } from "../operations"
import { needs } from "../operations/needs"
import { OPEN_TURN, TURN_REASONS } from "../../engine/src/talk/types"
import { DEMO, startStand } from "./stand"
import { answers, exchanges, others, rooms, talk, told, under } from "./messages"

test("every example fits its operation, and a client without a factory answers with them", async () => {
  for (const [name, data] of Object.entries(talk)) expect([name, fault(operation(name as Name).out, data)?.says]).toEqual([name, undefined])
  for (const message of [...Object.values(under), ...Object.values(answers), ...told, ...Object.values(others)]) expect([message.body, fault(operation("messages.post").out, message)?.says]).toEqual([message.body, undefined])
  const client = fakeClient({ all: true, data: talk as never }), posted = await client.any("messages.post", { project: "garden-shop", to: "coder-1", text: "How far are you?", thread: "G12" })
  expect(posted).toMatchObject({ got: "data", data: { turns: [{ state: "waits", says: "Mara reads this at the next step." }] } })
})
test("every state has a line, and every reason is one that the engine has", () => {
  const turns = Object.values(under).flatMap(message => message.turns!)
  expect([...new Set(turns.map(({ state }) => state))].sort()).toEqual(["answered", "failed", "left", "looking", "passed", "people", "read", "waits"])
  expect(turns.filter(({ says, state }) => (says === "") !== (state === "answered"))).toEqual([])
  expect(turns.flatMap(({ reason }) => (reason && !Object.hasOwn(TURN_REASONS, reason) ? [reason] : []))).toEqual([])
  expect(OPEN_TURN.every(state => turns.some(turn => turn.state === state))).toBe(true)
  expect(Object.values(answers).flatMap(({ wish }) => (wish ? [wish.state] : [])).sort()).toEqual(["back", "declined", "goal", "with-quin", "work"])
  expect(exchanges.map(({ state }) => state)).toEqual(["talking", "settled", "look-again", "by-quin", "stopped"])
  expect(new Set(rooms.map(({ kind }) => kind)).size).toBe(6)
})
// With the rooms of the service these three work, and there is nothing to refuse.
test.skipIf(needs["server.rooms"].done)("a field that is in the catalogue before it works is refused by its name, and never passed over", async () => {
  const s = await startStand()
  try {
    for (const input of [{ around: "new" }, { exchange: "x_1" }, { full: true }]) {
      const got = await s.api.call(s.caller("viewer"), "messages.list", { project: DEMO, ...input })
      expect([input, got.got === "problem" && [got.problem.code, got.problem.at]]).toEqual([input, ["not-built", Object.keys(input)[0]!]])
    }
    const search = searchHandlers({ ports: () => [] })["search.all"]!, at = { caller: s.caller("viewer"), signal: new AbortController().signal } as never
    for (const input of [{ room: "G12" }, { from: "coder-1" }, { since: 1 }]) await expect(search.run({ find: "tax", ...input }, at)).rejects.toMatchObject({ code: "not-built" })
  } finally { await s.stop() }
})
