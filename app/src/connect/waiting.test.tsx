// The same pages with the table as it is today, which does not know the calls of the vault and of the connections yet: nothing
// of them is drawn, nothing is asked for that nobody can answer, and what is there already can be used.

import { screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { Automations } from "./Automations"
import { Connections } from "./Connections"
import { closeRooms, openRoom, seen } from "./open-room"
import { isSoon } from "./samples"
import { Vault } from "./Vault"

// Taken out, so that this holds also on the day when the table has them.
vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  return { ...rest, TABLE: Object.fromEntries(Object.entries(TABLE).filter(([name]) => !/^(connectors|plugins|secrets|automations)\./.test(name))) }
})
afterEach(closeRooms)

it.each([["Connections", Connections, /connect other services/], ["Vault", Vault, /keep keys/]] as const)("%s says that this factory cannot do it yet", async (_, Page, what) => {
  const { service } = openRoom(Page)
  await seen("This factory cannot do that yet")
  await seen(what)
  expect(screen.queryByRole("button", { name: /Put in|Look|Find/ })).toBeNull()
  expect(service.asked.filter(({ path }) => isSoon(path))).toEqual([])
})

it("has the doors to the outside on the page of the automations, and nothing that starts by itself", async () => {
  const { service } = openRoom(Automations)
  await seen("Reports from outside")
  await seen("Telling another service")
  expect(screen.queryByText("Add one")).toBeNull()
  expect(service.asked.filter(({ path }) => isSoon(path))).toEqual([])
})
