// A change is sent once. Whatever happens to its answer, the person hears what became of it, and nothing is done twice.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { closeAll, open, refuse, Said, standIn, until, wait } from "./stand-in"

const goal = { project: "shop", title: "Search" }
const POST = "POST /projects/shop/goals"
const ask = { id: "ask_1", code: "K7QM", operation: "goals.cancel", state: "open", does: ["Stops the goal."], ways: [], seen: "digest-1" }

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(closeAll)

describe("a change", () => {
  it("is done, and what it touches is read again", async () => {
    const goals: string[] = []
    const factory = standIn({ [POST]: ({ body }: { body: { title: string } }) => { goals.push(body.title); return { id: "G1", ...body } }, "/projects/shop/goals": () => ({ items: goals.map((title) => ({ title })), next: null, mark: null }) })
    const { calls } = open(factory)
    const stop = calls.reads.watch("goals.list", { project: "shop" }, () => {})
    await until(() => factory.lines() === 1)
    const sent = await calls.change("goals.create", goal)
    expect(sent).toMatchObject({ got: "data", data: { id: "G1" } })
    // No event came, and the list is right all the same.
    await until(() => calls.reads.get("goals.list", { project: "shop" }).data?.items.length === 1)
    expect(factory.asked.find(({ method }) => method === "POST")!.key).toMatch(/^[0-9a-f]{32}$/)
    stop()
  })

  it("that is pressed twice goes out once", async () => {
    const factory = standIn({ [POST]: { id: "G1" } })
    factory.state.slow = 30
    const { calls } = open(factory)
    const both = await Promise.all([calls.change("goals.create", goal), calls.change("goals.create", { title: "Search", project: "shop" })])
    expect(both.map(({ got }) => got)).toEqual(["data", "data"])
    expect(factory.times(POST)).toBe(1)
    // Later the same words are a new thing.
    await calls.change("goals.create", goal)
    expect(factory.times(POST)).toBe(2)
  })

  it("that is refused says why, with the thing as it is now", async () => {
    const factory = standIn({ [POST]: refuse(409, "changed", "Somebody changed it.", { now: { title: "New" } }) })
    const { calls } = open(factory)
    expect(await calls.change("goals.create", goal, { if: "v1" })).toMatchObject({ got: "no", why: { code: "changed", now: { title: "New" } } })
    expect(factory.asked[0]!.headers["If-Match"]).toBe('"v1"')
  })
})

describe("a lost answer", () => {
  it("is looked for by its number, and the change is not sent again", async () => {
    const factory = standIn({ [POST]: { id: "G1" } })
    factory.state.lose = "answer"
    const { calls } = open(factory)
    expect(await calls.change("goals.create", goal)).toMatchObject({ got: "data", data: { id: "G1" } })
    expect(factory.times(POST)).toBe(1)
    expect(factory.asked.at(-1)!.path).toBe(`/calls/${factory.asked[0]!.key}`)
  })

  it("of something that never arrived ends in a no, and sending it again keeps the number", async () => {
    const factory = standIn({ [POST]: { id: "G1" } })
    factory.state.lose = "question"
    const { calls } = open(factory)
    const heard = await calls.change("goals.create", goal)
    expect(heard.got).toBe("unsure")
    expect(calls.fates.get()).toMatchObject([{ is: "looking", name: "goals.create" }])
    // Pressing again while it is not known sends nothing.
    expect(await calls.change("goals.create", goal)).toBe(heard)
    expect(await (heard as { end: Promise<unknown> }).end).toMatchObject({ got: "no", why: { code: "not-done" } })
    expect(calls.fates.get()).toMatchObject([{ is: "not" }])
    factory.state.lose = null
    expect(await calls.change("goals.create", goal)).toMatchObject({ got: "data" })
    const keys = factory.asked.filter(({ method }) => method === "POST").map(({ key }) => key)
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
    // The sentence that it did not get through is not so any more.
    expect(calls.fates.get()).toEqual([])
  }, 12_000)

  it("of something that something in between brings much later is told all the same", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] })
    const factory = standIn({ [POST]: { id: "G1" } })
    factory.state.lose = "question"
    const { calls } = open(factory)
    const heard = await calls.change("goals.create", goal, { says: "your goal" })
    await vi.advanceTimersByTimeAsync(6_000)
    expect(await (heard as { end: Promise<unknown> }).end).toMatchObject({ got: "no", why: { code: "not-done" } })
    factory.kept.set(factory.asked[0]!.key!, { status: 200, answer: { id: "G1" } })
    await vi.advanceTimersByTimeAsync(31_000)
    expect(calls.fates.get()).toMatchObject([{ is: "arrived", says: "your goal" }])
    vi.useRealTimers()
  })

  it("while the factory is away is found when it is back, and nothing is sent when the line returns", async () => {
    const factory = standIn({ [POST]: { id: "G1" }, "/projects/shop/goals": { items: [], next: null, mark: null } })
    const { calls } = open(factory)
    const stop = calls.reads.watch("goals.list", { project: "shop" }, () => {})
    await until(() => factory.lines() === 1)
    factory.state.lose = "answer"
    const sending = calls.change("goals.create", goal, { says: "your goal" })
    factory.state.down = true
    factory.drop()
    // The answer was made already when the line went.
    factory.kept.set(factory.asked.find(({ method }) => method === "POST")!.key!, { status: 200, answer: { id: "G1" } })
    const heard = await sending
    expect(heard.got).toBe("unsure")
    await until(() => calls.status.get().is === "away")
    // Another one is not sent and not kept for later.
    expect(await calls.change("goals.create", { ...goal, title: "Other" })).toMatchObject({ got: "no", why: { code: "away" } })
    factory.state.down = false
    calls.tryNow()
    expect(await (heard as { end: Promise<unknown> }).end).toMatchObject({ got: "data", data: { id: "G1" } })
    expect(calls.fates.get()).toMatchObject([{ is: "arrived", says: "your goal" }])
    await wait(100)
    expect(factory.times(POST)).toBe(1)
    stop()
  }, 12_000)

  it("of a refusal that leaves it open is looked up once, and the reason stays", async () => {
    const factory = standIn({ [POST]: refuse(503, "engine-silent", "The engine does not answer.", { retry: 2 }) })
    const { calls } = open(factory)
    expect(await calls.change("goals.create", goal)).toMatchObject({ got: "no", why: { code: "engine-silent" } })
    expect(factory.asked.map(({ path }) => path.split("/")[1])).toEqual(["projects", "calls"])
  })

  it("that nobody can tell about says so", async () => {
    const factory = standIn({ [POST]: refuse(500, "broken") })
    const { calls } = open(factory)
    const door = factory.door
    expect(door).toBeTypeOf("function")
    factory.routes[POST] = ({ key }: { key: string }) => { factory.kept.set(key, { status: 503, answer: { code: "engine-silent", detail: "Nobody can tell." } }); return refuse(500, "broken") }
    expect(await calls.change("goals.create", goal)).toMatchObject({ got: "lost", why: { detail: "Nobody can tell." } })
  })
})

describe("a request for a person's yes", () => {
  const cancel = { project: "shop", goal: "G1" }
  const CANCEL = "POST /projects/shop/goals/G1/cancel"

  it("is handed over, and its end reaches whoever asked", async () => {
    let now: object = ask
    const factory = standIn({ [CANCEL]: new Said(202, ask), "/asks/ask_1": () => now })
    const { calls } = open(factory)
    const sent = await calls.change("goals.cancel", cancel)
    expect(sent).toMatchObject({ got: "ask", ask: { code: "K7QM" } })
    expect(calls.asks.get().map(({ id }) => id)).toEqual(["ask_1"])
    await until(() => factory.lines() === 1)
    now = { ...ask, state: "yes", result: { id: "G1", state: "canceled" } }
    factory.tell({ type: "ask.settled", id: "ask_1", project: null })
    expect(await (sent as { end: Promise<unknown> }).end).toMatchObject({ got: "data", data: { state: "canceled" } })
    expect(calls.asks.get()).toEqual([])
  })

  it("makes what it touches old again when it is done, and not only when it was asked", async () => {
    let now: object = ask
    let title = "Search"
    const factory = standIn({ [CANCEL]: new Said(202, ask), "/asks/ask_1": () => now, "/projects/shop/goals": () => ({ items: [{ title }], next: null, mark: null }) })
    const { calls } = open(factory)
    const stop = calls.reads.watch("goals.list", { project: "shop" }, () => {})
    const seen = () => calls.reads.get("goals.list", { project: "shop" }).data?.items[0]?.title
    await until(() => factory.lines() === 1 && seen() === "Search")
    const sent = await calls.change("goals.cancel", cancel)
    await until(() => factory.times("GET /projects/shop/goals") === 2)
    title = "Stopped"
    now = { ...ask, state: "yes", result: { id: "G1", state: "canceled" } }
    // Only the request is told of. What it did to the goal is not, as with people and invitations.
    factory.tell({ type: "ask.settled", id: "ask_1", project: null })
    await (sent as { end: Promise<unknown> }).end
    await until(() => seen() === "Stopped")
    stop()
  })

  it("that ends in a no did nothing", async () => {
    const factory = standIn({ [CANCEL]: new Said(202, ask), "/asks/ask_1": { ...ask, state: "no", result: null } })
    const { calls } = open(factory)
    const sent = await calls.change("goals.cancel", cancel)
    expect(await (sent as { end: Promise<unknown> }).end).toMatchObject({ got: "no", why: { code: "ask-no" } })
  })
})

describe("long work", () => {
  it("is followed to its end", async () => {
    let job: object = { id: "job_1", operation: "validations.run", state: "running", says: "It begins.", ended: null, result: null }
    const factory = standIn({ "POST /projects/shop/goals/G1/validations": new Said(202, job), "/jobs/job_1": () => job })
    const { calls } = open(factory)
    const sent = await calls.change("validations.run", { project: "shop", goal: "G1" })
    expect(sent.got).toBe("job")
    await until(() => factory.lines() === 1)
    job = { ...job, state: "done", ended: 5, result: { run: "V1" } }
    factory.tell({ type: "job.changed", id: "job_1" })
    expect(await (sent as { end: Promise<unknown> }).end).toMatchObject({ state: "done", result: { run: "V1" } })
  })
})

describe("a window that closed before the end was heard", () => {
  it("leaves the number and never the content, and the next one tells what became of it", async () => {
    const factory = standIn({ [POST]: { id: "G1" } })
    const secret = { ...goal, text: "What only the factory may know" }
    factory.state.lose = "answer"
    factory.state.slow = 40
    const first = open(factory)
    void first.calls.change("goals.create", secret, { says: "your goal" })
    await until(() => factory.kept.size === 1)
    const noted = JSON.stringify(Object.entries(localStorage))
    expect(noted).toContain(factory.asked[0]!.key!)
    expect(noted).not.toContain("only the factory")
    window.dispatchEvent(new Event("pagehide"))
    // The page is gone, and with it everything that it held.
    first.login.set({ token: null })
    const next = open(factory)
    await until(() => next.calls.fates.get()[0]?.is === "arrived")
    expect(next.calls.fates.get()).toMatchObject([{ says: "your goal", name: "goals.create" }])
    expect(JSON.stringify(Object.keys(localStorage))).not.toContain(factory.asked[0]!.key!)
    next.calls.readFate(factory.asked[0]!.key!)
    expect(next.calls.fates.get()).toEqual([])
    expect(factory.times(POST)).toBe(1)
  })

  it("is left alone while it may still live", async () => {
    const factory = standIn({ [POST]: { id: "G1" } })
    localStorage.setItem("daychain.f/here/sent:abc", JSON.stringify({ name: "goals.create", says: "your goal", at: Date.now(), by: "other", asked: Date.now() }))
    const { calls } = open(factory)
    await wait(50)
    expect(calls.fates.get()).toEqual([])
    expect(factory.asked).toEqual([])
  })
})

describe("whoever signs out meanwhile", () => {
  it("is told nothing that belongs to somebody else", async () => {
    const factory = standIn({ [POST]: { id: "G1" } })
    factory.state.slow = 40
    const { calls, login } = open(factory)
    const sending = calls.change("goals.create", goal)
    login.set({ token: "ben" })
    expect(await sending).toMatchObject({ got: "no", why: { code: "left" } })
    expect(calls.fates.get()).toEqual([])
  })
})
