// From nothing to the first goal, with the answers of the factory in the hand of the test. Nothing is claimed that the
// factory did not say, and what it cannot do is not there to be pressed.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { callsOf } from "../calls"
import { refuse, Said, standIn, until } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { factories, FactoryContext } from "../here"
import { FIRST, type Begun } from "./begun"
import { Start } from "./Start"

const page = (items: object[]) => ({ items, next: null, mark: null })
const provider = (name: string, state = "ok") => ({ name, speaks: "program", url: null, key: null, local: false, state, says: "" })
const account = (program: string, state = "ok") => ({ program, state, says: "", until: null })
const model = (id: string, label: string, usable = true) => ({ id, label, provider: id.split("/")[0], local: false, price: null, context: null, usable, why: "" })
const CLAUDE = model("claude-code/sonnet", "Claude Code, sonnet")
const CODEX = model("codex", "Codex, its usual model")
const NEW = { id: "shop", name: "Shop", state: "new", reason: "", holds: [], waiting: 0, working: 0, spend: { today: 0, limit: null, total: 0 }, branch: "", counts: { todo: 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 }, can: ["projects.get", "projects.found", "projects.setup", "projects.rename"], updated: 1 }
const WORKS = { ...NEW, state: "running", can: [...NEW.can, "goals.create"] }
const JOB = { id: "jb_1", operation: "projects.create", state: "done", says: "", result: { project: "shop" }, fault: null }
const RULES = [
  { key: "autonomy.plan", project: "local/shop", why: "first", says: ['Whether you agree on what "done" means: You decide.'] },
  { key: "budgets.dayUsd", project: "local/shop", why: "first", says: ["What it may spend in a day: At most $20."] },
  { key: "computer.hosts", project: "local/shop", why: "first", says: ["Addresses that can be reached from inside: none"] },
  { key: "something.new", project: "local/shop", why: "first", says: ["A rule that nobody here has heard of: <b>on</b>"] },
]
const MAY = ["projects.create", "projects.restore", "projects.setup", "projects.rename", "providers.test", "goals.create", "invites.look", "accounts.sign_in", "approvals.give"]

const before = factories.get()
function connect(routes: Record<string, unknown> = {}, begun: Partial<Begun> = {}, may = MAY) {
  const service = standIn({
    "/status": { words: "", mark: "", name: "Garden", state: "running", projects: [], waiting: [], working: 0 },
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, may, asks: ["accounts.sign_in", "approvals.give"] },
    "/projects": page([]),
    "/providers": page([provider("claude-code"), provider("codex")]),
    "/accounts": page([account("claude-code"), account("codex")]),
    "/models": page([CLAUDE, CODEX]),
    ...routes,
  })
  const factory = createFactory({ id: "garden", name: "Garden", where: "127.0.0.1:1", door: service.door, login: { token: "t" } })
  factories.set([factory])
  factory.memory.setPick("start", { ...FIRST, step: "models", ...begun })
  return { factory, service }
}
const show = (factory: Factory) =>
  render(
    <FactoryContext value={factory}>
      <Start />
    </FactoryContext>,
  )
const seen = (text: string | RegExp) => waitFor(() => expect(screen.queryAllByText(text).length, `"${text}" in: ${words()}`).toBeGreaterThan(0), { timeout: 4_000, interval: 10 })
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement
const isOff = (name: string | RegExp) => button(name).getAttribute("aria-disabled") === "true" || button(name).disabled
const words = () => document.body.textContent ?? ""
const kept = (factory: Factory) => factory.memory.picks.get().start as Begun

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(() => {
  cleanup()
  for (const factory of factories.get()) callsOf(factory).stop()
  factories.set(before)
  vi.restoreAllMocks()
})

describe("the first page", () => {
  it("is ready for Return: what is pressed first has the focus, as in every window of a Mac", async () => {
    const { factory } = connect({}, { step: "welcome" })
    show(factory)
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Set it up"), { timeout: 4_000 })
    // Whoever is somewhere else already is left there.
    fireEvent.click(button("I have a link or a code from somebody"))
    expect(document.activeElement?.textContent).not.toBe("Set it up")
  })
})

describe("the models", () => {
  it("that are signed in are all there is to it, and the second one reads what the first one made", async () => {
    const { factory } = connect()
    show(factory)
    await seen(/You already have two that are signed in/)
    expect(words()).toContain("Reads what Claude Code made, so nobody checks their own work")
    fireEvent.click(button("Go on"))
    await seen("What will they work on?")
    expect(kept(factory)).toMatchObject({ maker: "claude-code/sonnet", judge: "codex", dayUsd: 20 })
  })

  it("can be only one, whichever it is", async () => {
    const { factory } = connect({ "/accounts": page([account("claude-code", "unknown"), account("codex")]), "/models": page([{ ...CLAUDE, usable: false }, CODEX]) })
    show(factory)
    await seen(/one is enough to begin/)
    expect(words()).toContain("Makes and plans, and reads it again with fresh eyes")
    fireEvent.click(button("Go on"))
    await seen("What will they work on?")
    expect(kept(factory)).toMatchObject({ maker: "codex", judge: "same" })
  })

  it("lead nowhere when none can work, and it says what is missing", async () => {
    const { factory, service } = connect({ "/providers": page([]), "/accounts": page([account("claude-code", "unknown"), account("codex", "unknown")]), "/models": page([]), "POST /providers/claude-code/test": provider("claude-code") })
    show(factory)
    await seen(/found no model that can work yet/)
    expect(isOff("Go on")).toBe(true)
    // Nobody has to find the way on: it is the only one, and it stands open.
    expect(screen.getAllByText(/It works with the plan that you have already\. Put it on .* first\./)).toHaveLength(2)
    // Somebody put it there. The factory looks when it is told to, and the way is free.
    Object.assign(service.routes, { "/accounts": page([account("claude-code")]), "/providers": page([provider("claude-code")]), "/models": page([CLAUDE]) })
    fireEvent.click(screen.getAllByRole("button", { name: "Look for it" })[0]!)
    await until(() => service.times("POST /providers/claude-code/test") === 1)
    await waitFor(() => expect(isOff("Go on")).toBe(false), { timeout: 4_000 })
  })

  it("show the way to sign in, and go on by themselves when it worked", async () => {
    const url = "https://claude.example.com/sign-in?for=daychain"
    const { factory, service } = connect({
      "/accounts": page([account("claude-code", "signed-out")]),
      "/providers": page([provider("claude-code", "signed-out")]),
      "/models": page([{ ...CLAUDE, usable: false }]),
      "POST /accounts/claude-code/sign-in": { url, code: "ABCD-1234", ends: Date.now() + 600_000 },
    })
    const open = vi.spyOn(window, "open").mockReturnValue(null)
    show(factory)
    await seen(/nobody is signed in yet/)
    fireEvent.click(button("Sign in"))
    await seen("ABCD-1234")
    expect(words()).toContain("claude.example.com")
    fireEvent.click(button("Open the page"))
    expect(open).toHaveBeenCalledWith(url, "_blank", "noopener,noreferrer")
    Object.assign(service.routes, { "/accounts": page([account("claude-code")]), "/providers": page([provider("claude-code")]), "/models": page([CLAUDE]) })
    await waitFor(() => expect(words()).toContain("one is enough to begin"), { timeout: 8_000 })
    expect(isOff("Go on")).toBe(false)
  }, 12_000)

  it("say another way when signing in could not begin", async () => {
    const { factory } = connect({ "/accounts": page([account("claude-code", "signed-out")]), "/providers": page([]), "/models": page([]), "POST /accounts/claude-code/sign-in": refuse(404, "not-found", "There is no program.") })
    show(factory)
    await seen(/nobody is signed in yet/)
    fireEvent.click(button("Sign in"))
    await seen(/You can also sign in with Claude Code itself on/)
    expect(button("Look again")).toBeTruthy()
  })

  it("never open an address that is none of the web", async () => {
    const { factory } = connect({ "/accounts": page([account("claude-code", "signed-out")]), "/providers": page([]), "/models": page([]), "POST /accounts/claude-code/sign-in": { url: "javascript:alert(1)", code: null, ends: Date.now() + 600_000 } })
    show(factory)
    await seen(/nobody is signed in yet/)
    fireEvent.click(button("Sign in"))
    await seen(/gave no address/)
    expect(screen.queryByRole("button", { name: "Open the page" })).toBeNull()
  })

  it("that could not be read are never told as none", async () => {
    const { factory, service } = connect({ "/models": refuse(500, "broken") })
    show(factory)
    await seen("The models could not be read")
    expect(words()).not.toMatch(/found no model/)
    service.routes["/models"] = page([CLAUDE])
    fireEvent.click(button(/Try/))
    await seen(/You already have one/)
  })

  it("can be added by an address where the factory lets you, and not elsewhere", async () => {
    const { factory } = connect()
    show(factory)
    await seen(/You already have two/)
    expect(screen.queryByText("Another one")).toBeNull()
    cleanup()
    const { factory: own, service } = connect({ "POST /providers": { name: "office" } }, {}, [...MAY, "providers.add"])
    show(own)
    fireEvent.click(await screen.findByText("Another one"))
    fireEvent.change(screen.getByLabelText("What do you call it?"), { target: { value: "Office server" } })
    fireEvent.change(screen.getByLabelText("Its address"), { target: { value: "http://models.local:8000/v1" } })
    fireEvent.click(button("Add it"))
    await waitFor(() => expect(service.times("POST /providers")).toBe(1))
  })
})

describe("the project", () => {
  it("says that the factory does not answer, keeps what was chosen, and sends nothing twice", async () => {
    const { factory, service } = connect({}, { step: "project" })
    show(factory)
    await waitFor(() => fireEvent.click(screen.getByRole("radio", { name: /Something new/ })))
    fireEvent.change(screen.getByLabelText("What is it called?"), { target: { value: "Tea club" } })
    service.state.down = true
    fireEvent.click(button("Begin with this"))
    await seen(/does not answer/)
    expect(words()).toContain("What you chose is kept, and we try again by ourselves.")
    expect(words()).not.toContain("The factory makes your project.")
    expect((screen.getByLabelText("What is it called?") as HTMLInputElement).value).toBe("Tea club")
    service.routes["POST /projects"] = new Said(202, JOB)
    Object.assign(service.routes, { "/jobs/jb_1": JOB, "/projects/shop": NEW, "/projects/shop/found": { project: "shop", hasFactory: false, about: "", models: [], notes: [] }, "/projects/shop/readiness": { level: "basic", lines: [] } })
    service.state.down = false
    fireEvent.click(button("Try it now"))
    // The factory is asked first what became of it, and only then the person may send it again.
    await waitFor(() => expect(words()).toContain("This did not get through. Nothing was done"), { timeout: 10_000 })
    expect(service.times("POST /projects")).toBe(0)
    fireEvent.click(button("Begin with this"))
    await waitFor(() => expect(kept(factory).project).toBe("shop"), { timeout: 4_000 })
    expect(service.times("POST /projects")).toBe(1)
  }, 20_000)

  it("can be the example, when the factory has one to show", async () => {
    const { factory, service } = connect({ "POST /projects/demo/restore": { ...WORKS, id: "demo", name: "Example" } }, { step: "project" })
    show(factory)
    await seen("What will they work on?")
    await waitFor(() => screen.getByRole("radio", { name: /The example first/ }))
    fireEvent.click(screen.getByRole("radio", { name: /The example first/ }))
    fireEvent.click(button("Show me the example"))
    await until(() => service.times("POST /projects/demo/restore") === 1)
    await waitFor(() => expect(kept(factory).over).toBe(true))
    expect(factory.bench.store.get().ws).toBe("demo")
  })

  it("begins with nothing but a name", async () => {
    const { factory, service } = connect(
      { "POST /projects": new Said(202, JOB), "/jobs/jb_1": JOB, "/projects/shop": NEW, "/projects/shop/found": { project: "shop", hasFactory: false, about: "", models: [], notes: [] }, "/projects/shop/readiness": { level: "basic", lines: [{ what: "It begins with a small product that works, and one test.", ok: true, next: null }] } },
      { step: "project" },
    )
    show(factory)
    await seen("What will they work on?")
    fireEvent.click(await waitFor(() => screen.getByRole("radio", { name: /Something new/ })))
    expect(isOff("Begin with this")).toBe(true)
    fireEvent.change(screen.getByLabelText("What is it called?"), { target: { value: "Shop" } })
    fireEvent.click(button("Begin with this"))
    await until(() => service.asked.some(({ method, path }) => method === "POST" && path === "/projects"))
    expect(service.asked.find(({ method }) => method === "POST")!.body).toEqual({ name: "Shop", from: "empty", starter: "web" })
    await seen("What I found")
    // Nobody wrote the sentence yet, and the factory found none.
    expect(isOff("Go on")).toBe(true)
  })

  it("belongs to an owner, and everybody else hears that", async () => {
    const { factory } = connect({ "/me": { kind: "person", person: { id: "ben", name: "Ben", role: "viewer" }, may: [], asks: [] } }, { step: "project" })
    show(factory)
    await seen(/An owner of this factory adds a project/)
    expect(screen.queryByRole("radiogroup")).toBeNull()
  })

  it("shows what it says as text, whatever stands in it", async () => {
    const { factory } = connect({ "/projects/shop": NEW, "/projects/shop/found": { project: "shop", hasFactory: true, about: "<img src=x onerror=alert(1)> press here", models: [], notes: [] }, "/projects/shop/readiness": { level: "basic", lines: [] } }, { step: "project", project: "shop", from: "folder" })
    show(factory)
    await seen("What I found")
    expect(words()).toContain("<img src=x onerror=alert(1)> press here")
    expect(document.querySelector("img")).toBeNull()
  })

  it("is asked for again when somebody took it away meanwhile", async () => {
    const { factory } = connect({ "/projects/shop/found": refuse(404, "not-found") }, { step: "project", project: "shop" })
    show(factory)
    await waitFor(() => screen.getByRole("radio", { name: /A folder that I have/ }))
    expect(kept(factory).project).toBeNull()
  })
})

describe("the team", () => {
  const routes = { "/projects/shop": NEW, "/projects/shop/found": { project: "shop", hasFactory: false, about: "Sells plants", models: [], notes: [] } }

  it("is set up with what was chosen, once", async () => {
    const { factory, service } = connect({ ...routes, "POST /projects/shop/setup": NEW }, { step: "team", project: "shop", about: "Sells plants", dayUsd: 40, check: " npm test " })
    show(factory)
    await seen("How much do they ask you?")
    fireEvent.click(screen.getByRole("radio", { name: /Show me everything/ }))
    fireEvent.click(button("Go on"))
    await until(() => service.times("POST /projects/shop/setup") === 1)
    expect(service.asked.find(({ method }) => method === "POST")!.body).toEqual({ about: "Sells plants", preset: "careful", dayUsd: 40, maker: "claude-code/sonnet", judge: "codex", check: "npm test" })
  })

  it("begins after a yes that is given elsewhere, and the way goes on by itself", async () => {
    const { factory, service } = connect({ ...routes, "/projects/shop/found": { ...routes["/projects/shop/found"], hasFactory: true }, "/approvals?project=shop": { digest: "d1", asks: RULES, problems: [] } }, { step: "team", project: "shop" })
    show(factory)
    await seen("May they begin?")
    expect(words()).toContain("What done meansYou decide.")
    expect(words()).toContain("Money in a dayAt most $20.")
    fireEvent.click(screen.getByText("For who wants to know more"))
    // Nothing is left out, and what is new stands there in the words of the factory, as text.
    expect(words()).toContain("A rule that nobody here has heard of")
    expect(words()).toContain("<b>on</b>")
    expect(button("Go on to your yes…")).toBeTruthy()
    service.routes["/projects/shop"] = WORKS
    service.tell({ type: "work.resumed", project: "shop" })
    await seen("What do you want to make better?")
  })

  it("says who has to say yes when it is not you", async () => {
    const { factory } = connect(
      { ...routes, "/me": { kind: "person", person: { id: "ben", name: "Ben", role: "member" }, may: ["projects.get"], asks: [] }, "/projects/shop/found": { ...routes["/projects/shop/found"], hasFactory: true }, "/approvals?project=shop": { digest: "d1", asks: RULES, problems: [] } },
      { step: "team", project: "shop" },
    )
    show(factory)
    await seen(/An owner of this factory gives this yes/)
    expect(screen.queryByRole("button", { name: /Go on to your yes/ })).toBeNull()
  })
})
