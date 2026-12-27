import { expect, test } from "bun:test"
import type { CallError } from "../ends"
import { fakeClient } from "../fake"

test("the stand-in answers with things that fit, and refuses what is wrong", async () => {
  const client = fakeClient({ data: { "goals.create": input => ({ ...goal, title: (input as { title: string }).title }) } }), goal = await fakeClient().call("goals.create", { project: "p", title: "x" })
  expect((await client.call("goals.create", { project: "garden-shop", title: "Search" })).title).toBe("Search")
  expect((await client.call("tasks.list", { project: "garden-shop", waiting: true })).items[0]!.id).toBe("T41")
  // @ts-expect-error A name that is not there is found before anything runs.
  await expect(client.call("goals.make", {})).rejects.toThrow('There is no operation named "goals.make".')
  // @ts-expect-error So is a field that is not there.
  const wrong = await client.call("goals.create", { project: "p", title: "t", money: 3 }).catch((error: unknown) => error)
  expect((wrong as CallError).problem).toMatchObject({ code: "wrong", at: "money", status: 400 })
  await expect(client.call("changes.explain", { project: "p", change: "T1" })).rejects.toThrow("not built")
  expect((await client.ask("domains.check", { project: "p", place: "live", host: "garden.example" }))).toMatchObject({ got: "problem", problem: { code: "not-built" } })
  expect((await client.ask("tasks.retry", { project: "p", task: "T1" }, { try: true })).got).toBe("try")
  expect(client.asked.map(call => call.name)).toContain("tasks.retry")
})
