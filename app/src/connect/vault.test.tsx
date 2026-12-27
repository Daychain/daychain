// The vault: what is there and who uses it, a key that is put in without this page ever having it, and one that is gone.

import { screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { refuse } from "../calls/stand-in"
import { answerYes, button, closeRooms, line, MEMBER, openRoom, press, seen, sent, write } from "./open-room"
import { KEYS } from "./samples"
import { Vault } from "./Vault"

const shell = vi.hoisted(() => ({ has: false, asked: [] as { name: string; args: Record<string, unknown> }[], then: (): unknown => ({ done: "saved" }) }))
vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  return { ...rest, TABLE: { ...TABLE, ...(await vi.importActual<typeof import("./samples")>("./samples")).SOON } }
})
// The window of the desktop app. What is typed there it hands to the factory itself, and says here only whether that worked.
vi.mock("../../../shell/ui/calls", async (real) => ({
  ...(await real<object>()),
  can: async (name: string) => shell.has && name === "secret_put",
  call: async (name: string, args: Record<string, unknown>) => (shell.asked.push({ name, args }), shell.then()),
}))
/** Made up. It is what somebody types into the window. */
const VALUE = "made-up-value-7f3a91c2"

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {}
  Object.assign(shell, { has: false, asked: [], then: () => ({ done: "saved" }) })
})
afterEach(closeRooms)

/** Everything that this page keeps, shows and sends, as one text. */
const everything = (service: ReturnType<typeof openRoom>["service"]): string => {
  const fields = [...document.querySelectorAll<HTMLInputElement>("input, textarea")].map(({ value }) => value)
  return [document.documentElement.outerHTML, ...fields, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie, location.href, JSON.stringify(service.asked), JSON.stringify(shell.asked), JSON.stringify([...service.kept.values()])].join("\n")
}

describe("what is in the vault", () => {
  it("says who uses each key and when it was used last, with those that need somebody first", async () => {
    openRoom(Vault)
    await seen("Its time is over")
    expect(screen.getByRole("list", { name: "Keys" }).textContent).toMatch(/^Sentry.*GitHub.*Models of Acme/)
    await seen(/^Used by GitHub and the code of (Shop|Garden shop), last used /)
    await seen(/It ends on /)
    await seen(/never used so far/)
  })

  it("is no empty vault when it could not be read", async () => {
    openRoom(Vault, { routes: { "/secrets": refuse(500, "broken") } })
    await seen("The keys could not be read")
    expect(screen.queryByText("No keys yet")).toBeNull()
  })

  it("says that it is locked, and what waits for it", async () => {
    openRoom(Vault, { routes: { "/secrets": { items: KEYS.map((each) => ({ ...each, state: "closed" })), next: null, mark: null } } })
    await seen("The vault is locked")
    await seen(/^We hold what needs one of these 5 keys/)
    expect(screen.queryByRole("button", { name: /^Put in a new one/ })).toBeNull()
  })

  it("shows a member what is there, and nothing to change it with", async () => {
    openRoom(Vault, { may: MEMBER, role: "member" })
    await line("GitHub")
    await seen("api.github.com, and nowhere else")
    expect(screen.queryByRole("button", { name: /Replace|Delete|Put in/ })).toBeNull()
  })

  it("has where each was used, also what was not let through", async () => {
    openRoom(Vault)
    await line("GitHub")
    await seen("Went to api.github.com")
    await seen("Was not let through to collect.somewhere.example")
  })
})

describe("putting a key in", () => {
  it("opens the window of the app, and this page never has the value", async () => {
    shell.has = true
    let typed = ""
    const { service, has } = openRoom(Vault, { own: true })
    shell.then = () => {
      // Somebody types it in the window, and the window gives it to the factory.
      typed = VALUE
      has.keys.push({ ...KEYS[0]!, id: "sending_mails", name: "SENDING_MAILS", about: "Sending mails", hosts: ["api.mail.example"], usedBy: [], lastUsed: null })
      return { done: "saved" }
    }
    await seen("GitHub")
    await press("Put in a key…")
    write("What it is for", "Sending mails")
    write("The only addresses it may go to", "https://api.mail.example/v1")
    expect([...document.querySelectorAll("input, textarea")].map((each) => each.getAttribute("type") ?? each.tagName)).not.toContain("password")
    await press("Type the key…")
    await waitFor(() => expect(shell.asked).toHaveLength(1))
    expect(typed).toBe(VALUE)
    expect(shell.asked[0]).toEqual({ name: "secret_put", args: { do: "add", factory: expect.any(String), name: "SENDING_MAILS", kind: "key", about: "Sending mails", hosts: ["api.mail.example"], to: "service" } })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await seen("Sending mails")
    expect(everything(service)).not.toContain(VALUE)
    expect(service.asked.flatMap(({ body }) => Object.keys(body))).not.toContain("value")
  })

  it("says why the window could not do it, and keeps what was written", async () => {
    shell.has = true
    shell.then = () => { throw new Error("The vault is locked.") }
    openRoom(Vault, { own: true })
    await seen("GitHub")
    await press("Put in a key…")
    write("What it is for", "Sending mails")
    write("The only addresses it may go to", "api.mail.example")
    await press("Type the key…")
    await seen("Nothing was put in. The vault is locked.")
    expect((screen.getByLabelText("What it is for") as HTMLInputElement).value).toBe("Sending mails")
  })

  it("gives a command that has no value in it, and is done when the key is there", async () => {
    const { service, has } = openRoom(Vault)
    await seen("GitHub")
    await press("Put in a key…")
    write("What it is for", "Sending mails")
    write("The only addresses it may go to", "api.mail.example")
    await press("Show me the command")
    await seen("daychain key:add SENDING_MAILS")
    expect(sent(service, "/secrets/prepare")).toEqual([{ project: "shop", name: "SENDING_MAILS", about: "Sending mails", hosts: ["api.mail.example"], kind: "key" }])
    Object.assign(has.keys.find(({ name }) => name === "SENDING_MAILS")!, { state: "ready", set: Date.now() })
    await waitFor(() => expect(screen.queryByText("daychain key:add SENDING_MAILS")).toBeNull(), { timeout: 5_000 })
  }, 9_000)

  it("takes no address that is none, and no name twice", async () => {
    openRoom(Vault)
    await seen("GitHub")
    await press("Put in a key…")
    write("What it is for", "GitHub")
    await seen("There is a key for this already. Say it in other words, or put a new value into the old one.")
    write("What it is for", "Mails")
    write("The only addresses it may go to", "not an address")
    await seen(/is no address/)
    expect((button("Show me the command") as HTMLButtonElement).disabled || button("Show me the command").getAttribute("aria-disabled") === "true").toBe(true)
  })
})

describe("a key that is gone", () => {
  it("says before it what stops, and after it where the key still works", async () => {
    const { service, has } = openRoom(Vault)
    await line("GitHub")
    await press("Delete it…")
    expect(sent(service, "/secrets/GITHUB/remove")).toEqual([])
    expect(await answerYes()).toMatch(/GitHub and the code of (Shop|Garden shop) cannot use it from then on\. Nobody can get the value back/)
    await seen("“GitHub” is deleted")
    const after = within(screen.getByRole("dialog"))
    expect(after.getByText(/The value is gone\. Nobody can use it any more/)).toBeTruthy()
    expect(after.getByText(/The key itself still works there until you end it: github\.com, Settings/)).toBeTruthy()
    expect(has.keys.some(({ name }) => name === "GITHUB")).toBe(false)
  })
})
