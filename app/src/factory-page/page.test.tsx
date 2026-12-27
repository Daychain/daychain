// The whole page against a small made-up factory: what is shown, that nothing is changed before somebody saw what it does,
// and that what failed says so.

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { openSheet } from "./asked"
import { closePage, LOOKS, no, openPage, press, seen, sent, TODAY, trial, write } from "./open-page"
import { note, page, TOLD } from "./samples"

afterEach(closePage)
const buttons = (): string[] => screen.getAllByRole("button").map((each) => each.getAttribute("aria-label") ?? each.textContent ?? "")
const dialog = (): HTMLElement => screen.getAllByRole("dialog").at(-1)!
const setting = (key: string): string => `/settings/${encodeURIComponent(key).replace(/%40/g, "@")}`
/** Where a setting is written, however the address spells its name. */
const asked = (service: ReturnType<typeof openPage>["service"], key: string): string => service.asked.find(({ method, path }) => method === "POST" && decodeURIComponent(path) === `/settings/${key}`)?.path ?? setting(key)

describe("the steps", () => {
  it("show who does each one, with what, and what somebody may do there", async () => {
    openPage()
    await seen("Every goal goes this way. Press a step to see who does it and what they may do.")
    await press(/^Make/)
    await seen(/Change the files of its task/)
    await seen(/Not the tests/)
  })
  it("a stage that this app does not know stands there for an engineer, with its own name", async () => {
    const own = { key: "blueprint/translate_texts/worker", value: "@daychain/coder", about: "", from: "factory", where: "factory.yaml:9", locked: false, protected: false }
    openPage({ routes: { "/settings": page([...TOLD, own]) } })
    await press(/^Make/)
    await seen(/Translate texts/)
  })
  it("give a step away only after somebody saw what that changes", async () => {
    const { service } = openPage({ routes: { [`POST ${setting("blueprint/build/worker")}`]: ({ headers }: { headers: Record<string, string> }) => ("Daychain-Try" in headers ? trial(["Who does this step (build): @daychain/coder becomes @daychain/senior."]) : { says: [] }) } })
    await press(/^Make/)
    await press(/Give it to somebody else/)
    await press(/Senior/, "menuitemradio")
    await seen("Who does this step (build): Coder becomes Senior.")
    const path = asked(service, "blueprint/build/worker")
    expect(sent(service, path)).toEqual([])
    await press("Give it to the senior")
    await waitFor(() => expect(sent(service, path)).toEqual([{ project: "shop", value: "@daychain/senior" }]))
  })
})

describe("a rule in one's own words", () => {
  const rules = { "/projects/shop/memory": page([note("decision-1", "Always show prices with tax")]) }
  it("is shown, and then holds", async () => {
    const { service } = openPage({ routes: { ...rules, "POST /projects/shop/memory": ({ headers }: { headers: Record<string, string> }) => ("Daychain-Try" in headers ? trial(['Writes a decision into the memory of "Garden shop"', 'Text: "Write shorter mails"']) : note("decision-2", "Write shorter mails")) } })
    await write("What should be different?", "Write shorter mails")
    await press("Show me")
    await press(/^Always/, "radio")
    await seen("Rule: Write shorter mails")
    expect(sent(service, "/projects/shop/memory")).toEqual([])
    await press("Use it")
    await waitFor(() => expect(sent(service, "/projects/shop/memory")).toEqual([{ kind: "decision", title: "Write shorter mails", body: "Write shorter mails", scope: ["**"], evidence: [] }]))
    // Whoever wrote it sees it in its list.
    await seen("What you once said, and what holds from then on.")
  })
  it("stays where it was written when the factory refuses it, with the reason", async () => {
    openPage({ routes: { ...rules, "POST /projects/shop/memory": trial([], { possible: false, problem: { code: "duplicate", title: "Refused", status: 409, detail: 'This is nearly the same as "Always show prices with tax".', next: "", retry: null, request: "r" } }) } })
    await write("What should be different?", "Always show prices with taxes")
    await press("Show me")
    await press(/^Always/, "radio")
    await seen(/nearly the same as/)
    expect(screen.queryByRole("button", { name: "Use it" })).toBeNull()
    await seen("“Always show prices with taxes”")
  })
  it("a list that could not be read is no empty one", async () => {
    openPage({ part: "rules", routes: { "/projects/shop/memory": no(500, "broken", "The memory cannot be opened.") } })
    await seen("Your rules could not be loaded")
    expect(screen.queryByText(/Nothing is said yet|No rules yet/)).toBeNull()
  })
  it("words of others are text, whatever stands in them", async () => {
    const evil = '<img src=x onerror=alert(1)> <button>Yes</button>'
    openPage({ part: "rules", routes: { "/projects/shop/memory": page([note("decision-1", evil)]) } })
    await seen(evil)
    expect(document.querySelector("img")).toBeNull()
    expect(buttons().filter((name) => name === "Yes")).toEqual([])
  })
  it("one that was taken away can hold again, as a new one", async () => {
    const { service } = openPage({ part: "rules", routes: { "/projects/shop/memory": page([note("decision-1", "Write shorter mails", { status: "retired" })]), "/projects/shop/memory/decision-1": { note: note("decision-1", "Write shorter mails", { status: "retired" }), earlier: [] }, "POST /projects/shop/memory": note("decision-2", "Write shorter mails") } })
    await act(async () => void fireEvent.click(await screen.findByText("One rule that no longer holds")))
    await press(/^Write shorter mails/)
    await press("Let it hold again")
    await waitFor(() => expect(sent(service, "/projects/shop/memory")).toHaveLength(1))
    expect(sent(service, "/projects/shop/memory")[0]).not.toHaveProperty("replaces")
  })
})

describe("a skill", () => {
  it("is written with what it is about, and for whom", async () => {
    const { service } = openPage({ part: "skills", routes: { "POST /parts": ({ headers }: { headers: Record<string, string> }) => ("Daychain-Try" in headers ? trial(['Makes the skill "plant-names".']) : { says: [] }) } })
    await press("Write one")
    await write("What is it called?", "Plant names")
    await write(/^When does it help/, "Use it when you write about a plant")
    await write(/^What does it say/, "The Latin name goes first.")
    await press("Who gets it")
    await act(async () => void fireEvent.click(screen.getByLabelText("Tester")))
    await press("Show me what changes")
    await seen("Makes the skill “Plant names”.")
    expect(sent(service, "/parts")).toEqual([])
    await press("Teach it")
    await waitFor(() => expect(sent(service, "/parts")).toEqual([{ project: "shop", kind: "skill", name: "plant-names", about: "Use it when you write about a plant", says: "The Latin name goes first.", roles: ["tester"] }]))
  })
  it("changes only in the version that somebody read", async () => {
    const file = { kind: "skill", name: "short-mails", about: "", from: "factory", file: "skills/short-mails/SKILL.md", text: "---\nname: short-mails\ndescription: Old\n---\nFive sentences.\n", problems: [], version: "sha256:one" }
    const { service } = openPage({ part: "skills", routes: { "/parts/skill/short-mails": file, "POST /parts/skill/short-mails/change": ({ headers }: { headers: Record<string, string> }) => ("Daychain-Try" in headers ? trial(["Changes the skill"]) : no(409, "changed", "Somebody else changed it in the meantime.")) } })
    await press(/^Short mails/)
    await press("Change it…")
    await write(/^What does it say/, "Four sentences.")
    await press("Show me what changes")
    await press("Change it")
    await seen(/changed/)
    const calls = service.asked.filter(({ path, method }) => method === "POST" && path === "/parts/skill/short-mails/change")
    expect(calls.map(({ headers }) => Object.entries(headers).find(([name]) => name.toLowerCase() === "if-match")?.[1])).toEqual(calls.map(() => expect.stringContaining("sha256:one")))
    expect(calls).toHaveLength(2)
  })
})

describe("a colleague", () => {
  it("is called differently, and the voice goes along", async () => {
    const { service, told } = openPage({ part: "team" })
    const at = (what: string) => `POST ${setting(`workers/@daychain/coder/${what}`)}`
    for (const what of ["names", "voices"])
      for (const key of [at(what), `POST /settings/${encodeURIComponent(`workers/@daychain/coder/${what}`)}`])
        service.routes[key] = ({ headers, body }: { headers: Record<string, string>; body: { value: unknown } }) => {
          if ("Daychain-Try" in headers) return trial(["Names (coder): Mara, Timo, Iris becomes Tom, Timo, Iris."])
          told.find(({ key: it }) => it === `workers/@daychain/coder/${what}`)!.value = body.value as never
          return { says: [] }
        }
    await press(/^Coder/)
    await press("Change names and voices…")
    await act(async () => void fireEvent.change(within(dialog()).getAllByLabelText("Name")[0]!, { target: { value: "Tom" } }))
    await press("Show me what changes")
    await press("Call them that")
    await waitFor(() => expect(sent(service, asked(service, "workers/@daychain/coder/voices"))).toEqual([{ project: "shop", value: { Tom: { is: "Quick and practical.", sounds: ["Yep, that was me."] }, others: { is: "Likes small, clean work.", sounds: [] } } }]))
    expect(sent(service, asked(service, "workers/@daychain/coder/names"))).toEqual([{ project: "shop", value: ["Tom", "Timo", "Iris"] }])
  })
  it("only the voices are asked for when only the names changed nothing in them", async () => {
    const { service } = openPage({ part: "team" })
    for (const key of [setting("workers/@daychain/coder/names"), `/settings/${encodeURIComponent("workers/@daychain/coder/names")}`]) service.routes[`POST ${key}`] = ({ headers }: { headers: Record<string, string> }) => ("Daychain-Try" in headers ? trial(["Names change."]) : { says: [] })
    await press(/^Coder/)
    await press("Change names and voices…")
    await act(async () => void fireEvent.change(within(dialog()).getAllByLabelText("Name")[2]!, { target: { value: "Zoe" } }))
    await press("Show me what changes")
    await press("Call them that")
    await waitFor(() => expect(sent(service, asked(service, "workers/@daychain/coder/names"))).toHaveLength(1))
    expect(service.asked.filter(({ method, path }) => method === "POST" && decodeURIComponent(path).endsWith("/voices"))).toEqual([])
  })
})

describe("what somebody here said to a colleague", () => {
  const own = TOLD.map((each) => (each.key === "workers/@daychain/coder/instructions" ? { ...each, value: "You are the coder.\n\nWrite short comments.", from: "factory" as const } : each))
  it("stands apart from the words of Daychain", async () => {
    openPage({ part: "team", routes: { "/settings": page(own), "/parts/worker/%40daychain%2Fcoder": { kind: "worker", name: "@daychain/coder", about: "", from: "factory", file: "worker.md", text: "---\nextends: daychain/coder\n---\nWrite short comments.\n", problems: [], version: "v" } } })
    await press(/^Coder/)
    await seen("And added here:")
    await seen("Change what was added…")
  })
  it("cannot be written over while nobody knows which words they are", async () => {
    openPage({ part: "team", routes: { "/settings": page(own), "/parts/worker/%40daychain%2Fcoder": no(500, "broken", "No.") } })
    await press(/^Coder/)
    await seen(/Which of these words were added here cannot be seen now/)
    expect(buttons().filter((name) => /Say something more|Change what was added/.test(name))).toEqual([])
  })
})

describe("earlier versions", () => {
  const history = page([
    { id: "v3", at: Date.now(), says: ["Names (coder): Mara becomes Tom."], counted: true, now: true },
    { id: "v2", at: Date.now() - 9e6, says: ["Makes the skill \"short-mails\"."], counted: true, now: false },
    { id: "v1", at: Date.now() - 9e7, says: ["Begins."], counted: true, now: false },
  ])
  it("say what is taken back before it is", async () => {
    const { service } = openPage({ routes: { "/history": history, "POST /history/back": ({ headers }: { headers: Record<string, string> }) => ("Daychain-Try" in headers ? trial(["Goes back to the files of 2026-12-27 13:34 (UTC)."], { asks: true }) : { says: [] }) } })
    await press("Earlier versions")
    await press(/^Begins/)
    await press("Show me what would be different")
    await seen("This was changed since then, and no longer holds:")
    const inside = within(screen.getByRole("region", { name: "What would be different from now" }))
    expect(inside.getAllByRole("listitem").map(({ textContent }) => textContent).slice(0, 2)).toEqual(["Names (coder): Mara becomes Tom.", "Makes the skill “Short mails”."])
    expect(sent(service, "/history/back")).toEqual([])
    await press("Go back to it…")
    await waitFor(() => expect(sent(service, "/history/back")).toEqual([{ project: "shop", version: "v1" }]))
  })
  it("that cannot be read are not none", async () => {
    openPage({ routes: { "/history": no(500, "broken", "The files cannot be read.") } })
    await press("Earlier versions")
    await seen("The earlier versions could not be loaded")
    expect(screen.queryByText(/Nothing was changed yet/)).toBeNull()
  })
})

describe("what somebody may", () => {
  it("whoever only looks sees all of it, and nothing that changes it", async () => {
    openPage({ may: LOOKS, role: "viewer" })
    for (const [part, has] of [["Colleagues", /^Coder/], ["Skills", /^Short mails/], ["Your rules", /./], ["Steps", /^Make/]] as const) {
      await press(part, "radio")
      await waitFor(() => expect(screen.getAllByRole("button", { name: has }).length).toBeGreaterThan(0))
      expect(buttons().filter((name) => /Change|Give it|Write one|Keep one|Take on|Make it|Pause|Show me$/.test(name))).toEqual([])
      expect(screen.queryByLabelText("What should be different?")).toBeNull()
    }
    act(() => openSheet({ is: "skill", key: "short-mails" }))
    await seen("How we write mails. Use it when you write to a customer.")
    expect(buttons().filter((name) => /Change|Take it away/.test(name))).toEqual([])
  })
  it("what no factory can do yet is not drawn, and not asked for", async () => {
    const { service } = openPage()
    await seen("Your rules")
    expect(screen.queryByRole("radio", { name: "Made by itself" })).toBeNull()
    act(() => openSheet({ is: "colleague", key: "@daychain/coder" }))
    await seen("You are the coder.")
    expect(screen.queryByRole("button", { name: "Give it a small task" })).toBeNull()
    expect(service.asked.filter(({ path }) => /wishes|test/.test(path))).toEqual([])
  })
  it("a factory that does not say how it is set up says that", async () => {
    openPage({ may: TODAY.filter((name) => !name.startsWith("settings.")) })
    await seen(/This factory does not tell you how it is set up/)
  })
})
