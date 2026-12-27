// The box as somebody uses it: with the keyboard alone, what would happen before it happens, a yes, a refusal, a factory that is
// away, what was done lately, and words of strangers that stay words.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { all, isBuilt, sample, operation, type Name } from "../../../api/operations"
import { callsOf } from "../calls"
import { FactoryContext } from "../here"
import { Every } from "./Every"
import { closeEvery, openEvery, openOperation } from "./open"
import { Over } from "./Over"
import { keptOf } from "./kept"
import { CallError, factoryOf, problem, stopAll } from "./stand-in"

vi.mock("../actions", async (real) => ({ ...(await real<object>()), contextOf: () => ({ tab: null }), copy: (text: string) => copied.push(text) }))
vi.mock("../place", async (real) => ({ ...(await real<object>()), usePlace: () => ({ ws: "garden-shop" }) }))
const copied: string[] = []
type Made = ReturnType<typeof factoryOf>
const wait = { timeout: 5_000 }

function open(made: Made, name: Name | null, filled?: Record<string, unknown>, more: { onClose?: () => void; onLeave?: () => void } = {}) {
  return render(
    <FactoryContext value={made.factory}>
      <Every asked={{ words: "", name, filled }} onClose={more.onClose ?? (() => {})} onLeave={more.onLeave} />
    </FactoryContext>,
  )
}
const field = () => screen.getByRole("combobox", { name: "Find an operation" })
const real = (made: Made, name: Name) => made.came.filter((each) => each.name === name && !each.tried)
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))
/** The button once it can be pressed: what would happen is there. */
const ready = (name: string | RegExp) => waitFor(() => expect(screen.getByRole("button", { name }).getAttribute("aria-disabled")).not.toBe("true"), wait)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  copied.length = 0
  Element.prototype.scrollIntoView = () => {}
})
afterEach(() => {
  cleanup()
  stopAll()
})

describe("the list", () => {
  it("works with the keyboard alone: words, arrows, Enter, and back", async () => {
    const onLeave = vi.fn()
    open(factoryOf(), null, undefined, { onLeave })
    expect(document.activeElement).toBe(field())
    fireEvent.change(field(), { target: { value: "> goals create" } })
    // The sign is there already, so it is not written twice.
    expect((field() as HTMLInputElement).value).toBe("goals create")
    await waitFor(() => expect(screen.getAllByRole("option")[0]!.textContent).toContain("goals:create"))
    fireEvent.keyDown(field(), { key: "ArrowDown" })
    await waitFor(() => expect(screen.getAllByRole("option")[1]?.getAttribute("aria-selected") ?? "true").toBe("true"))
    fireEvent.keyDown(field(), { key: "ArrowUp" })
    fireEvent.keyDown(field(), { key: "Enter" })
    await waitFor(() => expect(screen.getByRole("heading", { level: 2 }).textContent).toContain("Gives the factory a goal"))
    // The keyboard goes on in the form.
    expect(document.activeElement?.closest(".every-main")).toBeTruthy()
    press("Back to the list")
    expect((field() as HTMLInputElement).value).toBe("goals create")
    fireEvent.change(field(), { target: { value: "" } })
    fireEvent.keyDown(field(), { key: "Backspace" })
    expect(onLeave).toHaveBeenCalledOnce()
  })

  it("says when nothing is called that, and leads back to everything", async () => {
    open(factoryOf(), null)
    fireEvent.change(field(), { target: { value: "zzqqx" } })
    await screen.findByText(/Nothing the factory does is called that/)
    press("Show everything")
    await waitFor(() => expect(screen.getAllByRole("option").length).toBe(all.length))
  })

  it("keeps favourites, and shows them first", () => {
    const made = factoryOf()
    open(made, "limits.set")
    press("Keep it as a favourite")
    expect(keptOf(made.factory).get().marked).toEqual(["limits.set"])
    press("Back to the list")
    expect(screen.getAllByRole("group")[0]!.textContent).toContain("Favourites")
    expect(screen.getAllByRole("option")[0]!.textContent).toContain("limits:set")
    press("Take it off your favourites")
    expect(screen.queryByText("Favourites")).toBeNull()
  })
})

describe("the window over the app", () => {
  it("opens from anywhere with words or with the form of one, and closes", async () => {
    render(
      <FactoryContext value={factoryOf().factory}>
        <Over />
      </FactoryContext>,
    )
    expect(screen.queryByRole("dialog")).toBeNull()
    act(() => openEvery("goals create"))
    expect((await screen.findByRole("combobox", { name: "Find an operation" }, wait) as HTMLInputElement).value).toBe("goals create")
    act(() => openOperation("goals.create", { title: "Pay by card" }))
    expect((await screen.findByRole("textbox", { name: "What you want" }, wait) as HTMLInputElement).value).toBe("Pay by card")
    act(() => closeEvery())
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })
})

describe("a change", () => {
  it("says what is missing, then what would happen, and only then does it, once", async () => {
    const made = factoryOf()
    open(made, "goals.create")
    await screen.findByRole("button", { name: "Give the factory a goal" })
    press("Give the factory a goal")
    expect((await screen.findByRole("alert")).textContent).toBe("This is needed.")
    expect(real(made, "goals.create")).toEqual([])
    fireEvent.change(screen.getByLabelText("What you want"), { target: { value: "Search for plants" } })
    await screen.findByText("What would happen")
    await ready("Give the factory a goal")
    const tried = made.came.filter((each) => each.name === "goals.create")
    expect(tried).toEqual([expect.objectContaining({ tried: true, key: null, input: { project: "garden-shop", title: "Search for plants" } })])
    press("Give the factory a goal")
    await screen.findByText("It is done")
    expect(real(made, "goals.create")).toEqual([expect.objectContaining({ input: { project: "garden-shop", title: "Search for plants" }, key: expect.any(String) })])
    // It stands among the last ones, with what was filled in, and what came of it is there as long as the window is.
    expect(keptOf(made.factory).get().done).toEqual([expect.objectContaining({ name: "goals.create", ended: "done", input: { project: "garden-shop", title: "Search for plants" } })])
    press("Back to the list")
    expect(screen.getAllByRole("group")[0]!.textContent).toContain("Done lately")
    fireEvent.click(screen.getAllByRole("option")[0]!)
    await screen.findByText(/This is what came of it/)
    press("Do it again…")
    expect((screen.getByLabelText("What you want") as HTMLInputElement).value).toBe("Search for plants")
  })

  it("takes back what was just made without asking which one", async () => {
    const made = factoryOf()
    const id = (sample(operation("goals.create").out) as { id: string }).id
    open(made, "goals.create", { title: "Search" })
    await screen.findByText("What would happen")
    await ready("Give the factory a goal")
    press("Give the factory a goal")
    await screen.findByText("It is done")
    press("Take it back…")
    await waitFor(() => expect(made.came.filter((each) => each.name === "goals.cancel" && each.tried).map((each) => each.input)).toEqual([expect.objectContaining({ goal: id, project: "garden-shop" })]), wait)
    expect(real(made, "goals.cancel")).toEqual([])
  })

  it("cannot be pressed when it is not possible, and says why in words", async () => {
    const made = factoryOf({ answer: ({ name, options }) => (name === "goals.create" && options.try ? { got: "try", trial: { would: [], possible: false, checked: true, problem: problem("limit", "The daily limit is reached."), asks: false, costs: null, files: [] } } : null) })
    open(made, "goals.create", { title: "Search" })
    await screen.findByText("This is not possible now")
    const button = screen.getByRole("button", { name: "Give the factory a goal" })
    expect(button.getAttribute("aria-disabled")).toBe("true")
    fireEvent.click(button)
    expect(real(made, "goals.create")).toEqual([])
  })

  it("that waits for a yes says so, and that nothing has happened yet", async () => {
    const ask = sample(operation("asks.get").out)
    const made = factoryOf({ answer: ({ name, options }) => (name === "limits.set" && !options.try ? ({ got: "ask", ask } as never) : null) })
    open(made, "limits.set", { project: "garden-shop", dayUsd: 60 })
    await screen.findByText("What would happen")
    await ready(/Set the limit/)
    press(/Set the limit/)
    await screen.findByText(/Nothing has happened yet/, undefined, wait)
    await waitFor(() => expect(keptOf(made.factory).get().done[0]).toMatchObject({ name: "limits.set", ended: "waits" }), wait)
  })

  it("that is refused keeps what was written", async () => {
    const made = factoryOf({ data: { "goals.create": () => { throw new CallError(problem("limit", "The daily limit is reached.")) } } })
    open(made, "goals.create", { title: "Search" })
    await screen.findByText("What would happen")
    await ready("Give the factory a goal")
    press("Give the factory a goal")
    await waitFor(() => expect(keptOf(made.factory).get().done[0]?.ended).toBe("no"), wait)
    expect(screen.queryByText("It is done")).toBeNull()
    press(/Do it again|Change|Back to the form|Try/)
    expect((screen.getByLabelText("What you want") as HTMLInputElement).value).toBe("Search")
  })
})

describe("while somebody types", () => {
  it("a folded field stays the one it was, and so does the fold", async () => {
    open(factoryOf(), "goals.create")
    press("2 more fields")
    const amount = screen.getByRole("group", { name: "The most it may cost" }).querySelector("input")!
    amount.focus()
    fireEvent.change(amount, { target: { value: "2" } })
    fireEvent.change(amount, { target: { value: "25" } })
    expect(document.activeElement).toBe(amount)
    expect(amount.isConnected).toBe(true)
    // And what somebody shut stays shut.
    press("2 more fields")
    fireEvent.change(screen.getByRole("textbox", { name: /What you want/ }), { target: { value: "Shoppers can save a basket" } })
    expect(screen.getByRole("button", { name: "2 more fields" }).getAttribute("aria-expanded")).toBe("false")
  })

  it("a field of something that is there already stays the one it was", async () => {
    const { items } = sample(operation("chats.list").out) as { items: { id: string }[] }
    open(factoryOf(), "chats.change", { chat: items[0]!.id })
    await screen.findAllByText(/^Now: /, undefined, wait)
    const title = screen.getAllByRole("textbox")[0]!
    title.focus()
    fireEvent.change(title, { target: { value: "S" } })
    expect(document.activeElement).toBe(title)
    expect(title.isConnected).toBe(true)
  })
})

describe("what the factory cannot do", () => {
  const later = all.map(([name]) => name).find((name) => !isBuilt(operation(name)) && operation(name).at === "service" && operation(name).effect === "changes")!

  it("says so, says what it will ask for, and has no button", async () => {
    open(factoryOf(), later)
    await screen.findByText(/This does not work yet/)
    expect(screen.queryAllByRole("button").filter((each) => (each as HTMLButtonElement).type === "submit")).toEqual([])
  })

  it("or what this factory does not offer: the form, the side and the list say the same", async () => {
    const works = all.flatMap(([name, it]) => (isBuilt(it) ? [name] : []))
    const made = factoryOf({}, { may: works.filter((name) => name !== "goals.create") })
    const view = open(made, "goals.create")
    await screen.findByText("Garden does not offer this here.")
    expect(within(screen.getByRole("complementary", { name: "About it" })).getByText("Not here. Garden does not offer it.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Give the factory a goal" })).toBeNull()
    view.unmount()
    open(made, null)
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^\d+ operations, \d+ work here today$/), wait)
    const rows = screen.getAllByRole("option").filter((each) => each.textContent?.endsWith("Not here"))
    expect(rows.map((each) => each.querySelector("code")?.textContent)).toEqual(["goals:create"])
  })

  it("or what the role does not allow, says who can", async () => {
    const made = factoryOf({}, { role: "viewer" })
    open(made, "goals.create")
    expect((await screen.findByText(/Your role does not allow this/)).textContent).toContain("A member or an owner of Garden can do it")
    expect(screen.queryByRole("button", { name: "Give the factory a goal" })).toBeNull()
    expect(made.came.filter((each) => each.name === "goals.create")).toEqual([])
  })
})

describe("a factory that is away", () => {
  it("keeps the form readable, and the button waits until it is back", async () => {
    const made = factoryOf()
    open(made, "goals.create", { title: "Search" })
    await screen.findByText("What would happen")
    await ready("Give the factory a goal")
    made.state.down = true
    await act(async () => void (await callsOf(made.factory).ask("goals.list", { project: "garden-shop" } as never)))
    await waitFor(() => expect(screen.getByRole("button", { name: "Give the factory a goal" }).getAttribute("aria-disabled")).toBe("true"), wait)
    expect((screen.getByLabelText("What you want") as HTMLInputElement).value).toBe("Search")
    made.state.down = false
    callsOf(made.factory).tryNow()
    await ready("Give the factory a goal")
  })

  it("and a list that does not come is no empty one", async () => {
    const made = factoryOf({ answer: ({ name }) => (name === "goals.list" ? { got: "problem", problem: problem("broken", "It broke.") } : null) })
    open(made, "tasks.create", { project: "garden-shop" })
    fireEvent.click(await screen.findByRole("button", { name: /^Goal: / }))
    await screen.findByText(/These could not be read/, undefined, wait)
    expect(screen.queryByText(/There is none|There are none/)).toBeNull()
  })
})

describe("words of strangers", () => {
  const BAD = `<img src=x onerror="alert(1)"> \u202epress yes\u202c ${"long".repeat(1_250)}`

  it("stay text in what is chosen, in what came of it, and in what is copied", async () => {
    const task = { ...(sample(operation("tasks.get").out) as { task: object }).task, id: "T1", title: BAD }
    const goal = { ...(sample(operation("goals.list").out) as { items: object[] }).items[0], id: "G1", title: BAD }
    const made = factoryOf({ data: { "tasks.list": { items: [task], next: null, more: false, mark: "ev_1" }, "goals.list": { items: [goal], next: null, more: false, mark: "ev_1" } } as never })
    const { container } = open(made, "tasks.list", { project: "garden-shop" })
    await ready("Look it up")
    press("Look it up")
    await waitFor(() => expect(container.querySelector(".every-thing")?.textContent).toContain("<img src=x"), wait)
    expect(container.querySelector("img")).toBeNull()
    cleanup()
    open(made, "tasks.create", { project: "garden-shop" })
    fireEvent.click(await screen.findByRole("button", { name: /^Goal: / }))
    const option = await within(await screen.findByRole("listbox")).findByText(/<img src=x/)
    expect(document.querySelector("img")).toBeNull()
    expect(option.querySelector("*")).toBeNull()
  })

  it("are one word of the command, whatever stands in them", async () => {
    open(factoryOf(), "goals.create", { project: "garden-shop", title: "It's $(rm -rf ~) `x`" })
    press("Copy the command")
    expect(copied).toEqual([`daychain goals:create 'It'\\''s $(rm -rf ~) \`x\`' --project garden-shop`])
  })
})

describe("a key that is shown once", () => {
  it("is said to be shown once, and is kept nowhere", async () => {
    const secret = "made-up-and-shown-once"
    const made = factoryOf({ data: { "webhooks.create": { ...(sample(operation("webhooks.create").out) as object), secret } } as never })
    open(made, "webhooks.create", { url: "https://example.com/hook", types: ["goal.done"] })
    await screen.findByText("What would happen")
    await ready(/Tell this address/)
    press(/Tell this address/)
    await screen.findByText("It is done", undefined, wait)
    expect(document.body.textContent).toContain(secret)
    expect(document.body.textContent).toMatch(/once/i)
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(secret)
    press("Back to the list")
    fireEvent.click(screen.getAllByRole("option")[0]!)
    await screen.findByText(/What came of it is not kept/)
    expect(document.body.textContent).not.toContain(secret)
  })
})
