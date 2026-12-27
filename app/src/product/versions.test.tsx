// The version of Daychain and the copies of everything, against a service that refuses, asks and goes away like the real one.

import { act, cleanup, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { refuse, Said } from "../calls/stand-in"
import { button, press, seen, sent, write } from "../connect/open-room"
import { closeLive, openLive } from "./open-live"
import { hear, stepsOf } from "./Steps"
import { Versions } from "./Versions"

beforeEach(() => void (Element.prototype.scrollIntoView = () => {}))
afterEach(() => {
  cleanup()
  closeLive()
  localStorage.clear()
  sessionStorage.clear()
  vi.restoreAllMocks()
})

const NOW = Date.now()
const MAY = ["updates.check", "updates.install", "updates.go_back", "backups.list", "backups.create", "backups.check", "backups.restore", "backups.remove", "backups.set_word", "factory.settings", "factory.change_settings"]
const SETTINGS = { zone: "Europe/Amsterdam", port: 4400, address: null, computersMb: 6_000, bind: "127.0.0.1", hosts: [], localSignIn: true, updatesFrom: "https://downloads.example.com/daychain", copiesIn: null, copiesKept: 14 }
const copy = (id: string, days: number, more: object = {}) => ({ id, made: NOW - days * 86_400_000, bytes: 48_200_000, version: "0.4.0", where: `/data/copies/${id}`, checked: NOW - days * 86_400_000, ...more })
const COPIES = { items: [copy("b1", 0.3), copy("b2", 1, { checked: null }), copy("b3", 2, { wrong: "The archive ends in the middle." })], next: null, mark: null }
const WOULD: Record<string, object> = {
  "/updates/install": { would: ["Fetches Daychain 0.5.0 from downloads.example.com (41 MB), and uses it only when it was signed by Daychain.", "Makes a copy of the whole factory first."], asks: true },
  "/updates/go-back": { would: [], possible: false, problem: { code: "not-now", title: "", detail: "There is no version to go back to.", next: "", retry: null, request: "" } },
  "/backups/b2/restore": { would: ["The factory goes back to how it was.", "Everything since then is set aside: 3 goals."], asks: true },
}
const routes = (more: object = {}) => ({
  "/about": { name: "Garden", version: "0.4.0" },
  "/factory/settings": SETTINGS,
  "/updates": { have: "0.4.0", newest: "0.5.0", notes: "- An answer shows Saved, Received and Work goes on\n- <b>Home</b> tells what happened", safe: true },
  "/backups": COPIES,
  ...more,
})
const open = (more: object = {}, trial = WOULD) => openLive(Versions, { may: MAY, routes: routes(more), trial: (path) => trial[path] ?? null })

describe("a newer version", () => {
  it("stands there with what is new, as text, and with what happens when it is used", async () => {
    open()
    await seen("Daychain 0.5.0")
    await seen("It is ready for you. You have version 0.4.0.")
    await seen("<b>Home</b> tells what happened")
    await seen(/Fetches Daychain 0\.5\.0 from downloads\.example\.com/)
    await seen(/You get one more look, in a window of/)
    // Nothing to go back to: then nothing of it is drawn.
    expect(screen.queryByText("The version before is kept")).toBeNull()
  })

  it("is used after one press and a yes, and shows its steps", async () => {
    const job = { id: "job_5", operation: "updates.install", project: null, by: { kind: "person", id: "anna", name: "Anna" }, state: "running", says: "Daychain 0.5.0 is being fetched.", part: 0.1, result: null, error: null, made: Date.now(), ended: null as number | null }
    const { service } = open({ "POST /updates/install": () => new Said(202, { ...job }), "/jobs/job_5": () => ({ ...job }) })
    await waitFor(() => expect(button("Use version 0.5.0…").hasAttribute("disabled")).toBe(false))
    await seen(/Fetches Daychain/)
    await press("Use version 0.5.0…")
    await waitFor(() => expect(sent(service, "/updates/install")).toEqual([{ version: "0.5.0" }]))
    await seen("Changing over")
    await seen("Daychain 0.5.0 is being fetched.")
    expect(screen.queryByRole("button", { name: "Use version 0.5.0…" })).toBeNull()
    Object.assign(job, { says: "The new version starts.", part: 0.9 })
    act(() => service.tell({ type: "job.changed", id: "job_5", project: null }))
    await seen("The new version starts.")
    // What was said before stays there.
    await seen("Daychain 0.5.0 is being fetched.")
    // It goes away in the middle of it, and nobody has to worry.
    service.state.down = true
    service.drop()
    await seen("The factory changes over and does not answer for a minute or two. That is part of it, and this page goes on by itself.")
    service.state.down = false
    Object.assign(job, { state: "done", ended: Date.now(), says: "Daychain 0.5.0 runs." })
    await waitFor(() => expect(screen.queryByText("Changing over")).toBeNull(), { timeout: 9_000, interval: 50 })
  }, 15_000)

  it("asks nothing any more when the person keeps theirs", async () => {
    open()
    await seen("Daychain 0.5.0")
    await press("Keep my version")
    await seen("Version 0.5.0 is ready beside yours")
    expect(screen.queryByRole("button", { name: "Use version 0.5.0…" })).toBeNull()
    await press("Look at it again")
    await seen("What is new")
  })

  it("says what went wrong, without the command that is for a terminal", async () => {
    open({ "/updates": refuse(409, "not-now", "This Daychain was built without the public key that releases are signed with. It cannot tell a real update from a false one, so it takes none.") })
    await seen("Whether there is a newer version could not be asked")
    await seen(/Your own version\. Nothing about it changed\./)
    expect(screen.queryByText("You have the newest version")).toBeNull()
  })

  it("asks nobody outside when the factory has no address, and lets an owner give it one", async () => {
    const { service } = open({ "/factory/settings": { ...SETTINGS, updatesFrom: null }, "POST /factory/settings": { now: ["updatesFrom"], afterRestart: [] } })
    await seen("This factory looks for no newer versions")
    expect(service.times("/updates")).toBe(0)
    await press("Let it look…")
    write("The address of the list", "http://downloads.example.com")
    await seen(/It begins with https/)
    write("The address of the list", "https://downloads.example.com/daychain")
    await seen("It is done, and stands in the record.")
    await press("Look there")
    await waitFor(() => expect(sent(service, "/factory/settings")).toEqual([{ updatesFrom: "https://downloads.example.com/daychain" }]))
  })

  it("is not for a member", async () => {
    openLive(Versions, { may: [], role: "member" })
    await seen("An owner looks after this")
  })
})

describe("copies of everything", () => {
  it("say how old they are and whether they open, and one that nobody opened is not called whole", async () => {
    open()
    const list = await screen.findByRole("list", { name: "Copies of everything" })
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(3))
    const said = within(list).getAllByRole("listitem").map((each) => each.textContent)
    expect(said[0]).toContain("It was opened, and it is whole")
    expect(said[1]).toContain("Nobody has opened it yet")
    expect(said[2]).toContain("It is damaged")
    await seen("On the same disk as the factory")
    await seen(/When this disk breaks, they are gone too\..*The newest copy of each day stays for 14 days, and every copy of the last three days\./)
  })

  it("of another factory in the same folder do not make this one look safe", async () => {
    open({ "/backups": { ...COPIES, items: [copy("c1", 0.1, { of: "Garden shop" }), copy("b3", 2, { wrong: "The archive ends in the middle." })] } })
    await seen("None of them is whole. Make one now.")
    expect((await screen.findByRole("list", { name: "Copies of everything" })).textContent).toContain("Of Garden shop, not of this factory")
    closeLive()
    cleanup()
    open({ "/backups": { ...COPIES, items: [copy("c1", 0.1, { of: "Garden shop" })] } })
    await seen("None of them is a copy of this factory. Make one now.")
  })

  it("say what is not in them", async () => {
    open({ "/backups": { ...COPIES, items: [copy("b1", 0.3, { missing: "The project Blog is not in it, because its disk was away." })] } })
    await seen(/The newest one does not have everything\. The project Blog is not in it/)
  })

  it("are put back only after what is set aside was read", async () => {
    const { service } = open({ "POST /backups/b2/restore": refuse(409, "not-now", "Another copy is being made.") })
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^What to do with the copy of/ })).toHaveLength(3))
    await act(async () => screen.getAllByRole("button", { name: /^What to do with the copy of/ })[1]!.click())
    await press("Put it back…", "menuitem")
    await seen("Everything since then is set aside: 3 goals.")
    await press("Put it back")
    await waitFor(() => expect(sent(service, "/backups/b2/restore")).toHaveLength(1))
    await seen(/Another copy is being made/)
  })

  it("could not be read is not the same as none", async () => {
    open({ "/backups": refuse(500, "broken") })
    await seen("The copies could not be read")
    expect(screen.queryByText(/There is none yet/)).toBeNull()
  })

  it("open elsewhere with a word that is covered, shown once and forgotten", async () => {
    open({ "POST /backups/word": { word: "k7mw-a2px-9hrt-c4nd-w8qe-3vbz", says: "Write it on paper." } })
    await press("Make one…")
    await press("Make the word")
    await seen("It is covered. Look around you first.")
    expect(document.body.textContent).not.toContain("k7mw")
    expect(button("I have kept it").getAttribute("aria-disabled") ?? button("I have kept it").hasAttribute("disabled")).toBeTruthy()
    await press("Show it")
    await seen("k7mw-a2px-9hrt-c4nd-w8qe-3vbz")
    await press("I have kept it")
    await waitFor(() => expect(document.body.textContent).not.toContain("k7mw"))
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain("k7mw")
  })
})

describe("the steps of long work", () => {
  it("are noted once each, in the order in which they were said", () => {
    expect([hear("j", "One", 1), hear("j", "One", 2), hear("j", "Two", 3), hear("j", "", 4)]).toEqual([true, false, true, false])
    expect(stepsOf("j")).toEqual([{ says: "One", at: 1 }, { says: "Two", at: 3 }])
  })
})
