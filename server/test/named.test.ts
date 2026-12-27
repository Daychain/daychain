// The same agent has the same name in how it stands and in what happens.

import { expect, test } from "bun:test"
import type { PortEvent, ProjectPort } from "../../api/contract"
import { namedPort } from "../src/messages/named"

test("the sentence of a try has the name that the list of agents has", async () => {
  const told = [
    { at: "1", type: "attempt.started", id: "5", says: 'Coder 1 builds T1, "Coder 12 is a title".', data: { id: "5", agent: "coder-1" } },
    { at: "2", type: "task.changed", id: "T1", says: "Coder 1 is done.", data: { id: "T1" } },
    { at: "3", type: "message.posted", id: "m_1", says: "Coder 1 wrote in T1: \"x\"", data: null },
  ] as unknown as PortEvent[]
  const port = namedPort({ id: "shop", kind: "engine", async *events() { yield* told } } as unknown as ProjectPort, (_, seat) => ({ "coder-1": "Mara" })[seat] ?? seat), got: PortEvent[] = []
  for await (const event of port.events(null, new AbortController().signal)) got.push(event)
  expect(got[0]!.says).toStartWith("Mara (coder) builds T1")
  // Nobody is guessed at where the event does not say who it was, and what was written is told by the service alone.
  expect(got[1]!.says).toBe("Coder 1 is done.")
  expect(got[2]).toMatchObject({ type: "log", says: "" })
})
