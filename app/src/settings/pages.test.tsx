// The pages that are more than rows: the computer, the models, the record. What the factory cannot do yet is not drawn there,
// and stands there by itself as soon as it can: the table of the calls has those operations here before they are built.

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { callsOf } from "../calls"
import { refuse, routesOf, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { FactoryContext, factories } from "../here"
import { doctorOf } from "./doctor"
import { Settings } from "./Settings"

const SOON = vi.hoisted(() => ({
  "updates.check": "get /updates", "updates.install": "once /updates/install owner", "updates.go_back": "once /updates/go-back owner", "backups.list": "get /backups owner", "backups.create": "once /backups/create owner",
  "models.try": "once /models/try owner", "routing.set": "safe /routing owner", "breakers.list": "get ~/breakers", "breakers.reset": "safe ~/breakers/{name}/reset",
}))
vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  return { ...rest, TABLE: { ...TABLE, ...SOON } }
})

const page = (items: unknown[] = []) => ({ items, next: null, mark: null })
const TODAY = ["factory.about", "factory.doctor", "models.list", "providers.list", "providers.test", "accounts.list", "routing.get", "records.list", "records.export"]
const NOW = Date.now()
const model = (id: string, label: string) => ({ id, label, provider: id.split("/")[0], local: false, price: { fresh: 1, cached: 1, output: 1 }, context: null, usable: true, why: "" })
const did = (id: number, operation: string, more: object = {}) => ({ id, at: NOW, by: { kind: "person", id: "ben", name: "Ben", for: null, through: "browser" }, from: "127.0.0.1", operation, target: "shop", detail: "", ask: null, ok: true, ...more })

const before = factories.get()
const made: Factory[] = []
function open(arg: string, { may = TODAY, ...routes }: { may?: string[]; [path: string]: unknown } = {}) {
  const service = standIn({
    ...routesOf({ shop: { name: "Shop", can: may } }, may),
    "/about": { name: "Garden", key: "k", version: "0.4.0", zone: "Europe/Stockholm", can: may },
    "/doctor": { ok: true, lines: [{ what: "Git", ok: true, must: true, found: "git version 2", fix: null }] },
    "/providers": page([{ name: "claude-code", speaks: "program", url: null, key: null, local: false, state: "ok", says: "" }]),
    "/accounts": page([{ program: "claude-code", state: "ok", says: "", until: null }]),
    "/models": page([model("claude-code/sonnet", "Claude Code, sonnet"), model("claude-code/opus", "Claude Code, opus")]),
    "/routing": { roles: [{ role: "coder", picks: [{ pick: { program: "claude-code", provider: null, model: "sonnet", effort: "" }, tries: 0, landed: null, why: "" }] }] },
    "/records": page(),
    ...routes,
  })
  const factory = createFactory({ id: `p${made.length}`, name: "Garden", where: "127.0.0.1:1", door: service.door, login: { token: "t" } })
  made.push(factory)
  factories.set([factory])
  render(
    <FactoryContext value={factory}>
      <Settings {...({ project: "", arg, tabId: "setting" } as unknown as Parameters<typeof Settings>[0])} />
    </FactoryContext>,
  )
  return service
}
const SLOW = { timeout: 5_000, interval: 10 }
const see = (words: string | RegExp) => waitFor(() => expect(screen.getAllByText(words)[0]).toBeTruthy(), SLOW)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  made.splice(0).forEach((factory) => callsOf(factory).stop())
  factories.set(before)
})

describe("the computer", () => {
  it("draws no copy and no change of the version when the factory can make neither", async () => {
    open("machine")
    await see("Daychain 0.4.0")
    await see("Everything is there. 1 thing was looked at.")
    expect(screen.queryByText("Copy for safety")).toBeNull()
    expect(screen.queryByRole("button", { name: /Change over|Make one now/ })).toBeNull()
  })

  it("has both as soon as the factory can", async () => {
    const service = open("machine", {
      may: [...TODAY, ...Object.keys(SOON)],
      "/updates": { have: "0.4.0", newest: "0.5.0", notes: "Faster.", safe: true },
      "/backups": page([{ id: "c1", made: NOW, bytes: 1_000_000, version: "0.4.0", where: "/copies/c1.tar", checked: null }]),
      "POST /backups/create": { id: "job_1", kind: "backup", project: null, title: "A copy", state: "done", progress: null, result: null, error: null, started: NOW, ended: NOW, by: null },
    })
    await see(/Version 0\.5\.0 is ready\. You can go back afterwards\./)
    await see(/Nobody has tried it out yet\./)
    fireEvent.click(screen.getByRole("button", { name: "Make one now" }))
    await waitFor(() => expect(service.asked.some(({ method, path }) => method === "POST" && path === "/backups/create")).toBe(true), SLOW)
  })

  it("offers the version before only when there is one, and does not call it a fault when it looks for no newer one", async () => {
    const nothing = { would: [], possible: false, checked: true, problem: { code: "not-now", title: "Not now", detail: "There is no version to go back to.", next: "", retry: null, request: "" }, asks: true, costs: null, files: [] }
    const service = open("machine", { may: [...TODAY, ...Object.keys(SOON)], "/updates": refuse(409, "not-now", "Nobody gave this factory an address for newer versions, so it looks for none."), "POST /updates/go-back": nothing })
    await see("It does not look for newer versions yet.")
    await waitFor(() => expect(service.asked.some(({ path }) => path === "/updates/go-back")).toBe(true), SLOW)
    await new Promise((done) => setTimeout(done, 50))
    expect(screen.queryByRole("button", { name: /Go back/ })).toBeNull()
    cleanup()

    open("machine", { may: [...TODAY, ...Object.keys(SOON)], "/updates": refuse(502, "outside-silent", "The list of versions did not answer."), "POST /updates/go-back": { ...nothing, would: ["The factory runs Daychain 0.3.0 again."], possible: true, problem: null } })
    await see("Whether there is a newer one could not be found out.")
    await screen.findByRole("button", { name: "Go back to the one before…" }, SLOW)
  })

  it("says what is missing in plain words, without names of operations", () => {
    expect(doctorOf({ what: "Containers", ok: false, must: true, found: "x", fix: "Run docker" }).says).toMatch(/Start the container program/)
    expect(doctorOf({ what: "Codex", ok: false, must: false, found: "Nobody is signed in to Codex.", fix: "Sign the factory in with accounts.sign_in." }).says).toBe("Nobody is signed in to Codex. The work can go on without it.")
    expect(doctorOf({ what: "Something new", ok: false, must: true, found: "It is broken.", fix: "Turn it on." })).toEqual({ what: "Something new", says: "It is broken. Turn it on.", ok: false, must: true })
  })
})

describe("the models", () => {
  it("are looked at one by one, and say what came of it", async () => {
    const service = open("models", { "POST /providers/claude-code/test": { name: "claude-code", speaks: "program", url: null, key: null, local: false, state: "silent", says: "It did not answer in time." } })
    fireEvent.click(await screen.findByRole("button", { name: "Try it" }, SLOW))
    await see("It did not answer in time.")
    expect(service.asked.filter(({ path }) => path.endsWith("/test"))).toHaveLength(1)
  })

  it("only show who uses what as long as nothing can be chosen here", async () => {
    open("models")
    await see("Who uses what")
    await see("Coder")
    expect(screen.queryByRole("button", { name: /Coder begins with/ })).toBeNull()
  })

  it("are chosen here as soon as the factory can", async () => {
    const service = open("models", { may: [...TODAY, ...Object.keys(SOON)], "/projects/shop/breakers": page([{ name: "claude-code/opus", says: "It failed.", until: NOW + 60_000 }]), "POST /routing": { says: [], files: [], needsYes: false, written: true } })
    await see("Left alone for a while")
    fireEvent.click(await screen.findByRole("button", { name: /Coder begins with/ }, SLOW))
    fireEvent.click(await screen.findByRole("menuitemradio", { name: /opus/ }))
    await waitFor(() => expect(service.asked.find(({ method, path }) => method === "POST" && path === "/routing")?.body).toEqual({ project: "shop", role: "coder", picks: [{ program: "claude-code", provider: null, model: "opus", effort: "" }] }), SLOW)
  })
})

describe("the record", () => {
  it("says who did what, also what was refused, and never as something to press on", async () => {
    open("record", { "/records": page([did(3, "limits.set"), did(2, "secrets.test", { by: { kind: "program", id: "claude", name: "Claude Code for Ben", for: "Ben", through: "agent" }, ok: false, detail: "not-allowed: <b>It was not given this.</b>" }), did(1, "something.new")]) })
    await see("Changed a limit")
    await see("something.new")
    fireEvent.click(await screen.findByRole("button", { name: /Refused/ }))
    const sheet = await screen.findByRole("dialog")
    expect(within(sheet).getByText("The door for agents")).toBeTruthy()
    fireEvent.click(within(sheet).getByText("Exactly as it was written down"))
    await waitFor(() => expect(sheet.textContent).toContain("<b>It was not given this.</b>"))
    expect(sheet.querySelector("b")).toBeNull()
  })

  it("finds in what is shown, and says when nothing has the word", async () => {
    open("record", { "/records": page([did(2, "limits.set"), did(1, "goals.create")]) })
    await see("Changed a limit")
    fireEvent.change(screen.getByLabelText("Find in what is shown"), { target: { value: "goal" } })
    await waitFor(() => expect(screen.queryByText("Changed a limit")).toBeNull())
    expect(screen.getByText("Started a goal")).toBeTruthy()
  })

  it("that could not be read is not an empty one", async () => {
    open("record", { "/records": refuse(500, "broken") })
    await see("The record could not be read")
  })

  it("belongs to owners", async () => {
    open("record", { "/me": { kind: "person", person: { id: "vera", name: "Vera", role: "viewer", added: 1, removed: null }, may: TODAY.filter((name) => !name.startsWith("records")), asks: [] } })
    await see("The record is for owners")
    expect(within(document.querySelector<HTMLElement>(".set-main")!).queryByRole("searchbox")).toBeNull()
  })
})
