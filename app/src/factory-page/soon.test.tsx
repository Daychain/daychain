// What the factory made for itself, and trying a colleague out, on the day when the factory can: the table has those calls here.

import { act, screen, waitFor, within } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { openSheet } from "./asked"
import { closePage, LOOKS, no, openPage, press, seen, sent, TODAY, write } from "./open-page"
import { SOON } from "./samples"

vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  const { SOON } = await import("./samples")
  return { ...rest, TABLE: { ...TABLE, ...SOON } }
})
afterEach(closePage)
const may = [...TODAY, ...Object.keys(SOON)]

it("appears by itself, with what waits for somebody first and how much each is used", async () => {
  openPage({ may })
  await press("Made by itself", "radio")
  await seen("A check: Prices end in two digits")
  const list = within(screen.getByRole("list", { name: "Made by itself" }))
  expect(list.getAllByRole("listitem")[0]!.textContent).toContain("Waits for your yes. It helped on finished tasks")
  await seen("Made by the factory. Offered 41 times, opened 12 times, and 9 times in work that went in")
})
it("goes in with the yes of an owner, for exactly what was seen, and out again", async () => {
  const { service, has } = openPage({ may, part: "made" })
  await press(/A check: Prices/)
  await seen("It runs before a change is read.")
  await press("Let it in…")
  await waitFor(() => expect(sent(service, "/wishes/ws_2/settle")).toEqual([{ seen: "sha256:check", take: true }]))
  await press("Take it out again")
  await waitFor(() => expect(has.wishes.find(({ id }) => id === "ws_2")!.state).toBe("taken_out"))
})
it("takes what somebody misses, and keeps the words when that fails", async () => {
  const { service } = openPage({ may, part: "made", routes: { "POST /wishes": no(429, "limit", "Too much at once.") } })
  await press("Say what is missing")
  await write("What does the team need?", "Advice on how we write about plants")
  await press("Put it on the list")
  await seen(/Too much at once/)
  expect(screen.getByLabelText<HTMLTextAreaElement>("What does the team need?").value).toBe("Advice on how we write about plants")
  service.routes["POST /wishes"] = { id: "ws_9", title: "Advice", times: 0, tasks: 0, state: "collecting", made: null }
  await press("Put it on the list")
  await waitFor(() => expect(screen.queryByLabelText("What does the team need?")).toBeNull())
})
it("a list that cannot be read says so", async () => {
  openPage({ may, part: "made", routes: { "/wishes": no(500, "broken", "The list cannot be read.") } })
  await seen("What it made for itself could not be loaded")
  expect(screen.queryByText("Nothing yet")).toBeNull()
})
it("has nothing to press for whoever only looks", async () => {
  openPage({ may: [...LOOKS, "wishes.list", "wishes.usage"], role: "viewer", part: "made" })
  await press(/A check: Prices/)
  await seen("It runs before a change is read.")
  expect(screen.queryByRole("button", { name: /Let it in|Leave it out|Say what is missing/ })).toBeNull()
})
it("a colleague is tried on a small task, and says how that went", async () => {
  const { service } = openPage({ may, routes: {} })
  await seen("Your rules")
  const path = "/parts/worker/%40daychain%2Fcoder/test"
  for (const each of [path, "/parts/worker/@daychain%2Fcoder/test"]) service.routes[`POST ${each}`] = { ok: true, says: "It made the small task in one go." }
  act(() => openSheet({ is: "colleague", key: "@daychain/coder" }))
  await press("Give it a small task")
  await seen("It made the small task in one go.")
})
