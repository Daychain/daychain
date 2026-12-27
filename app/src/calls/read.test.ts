// Reading that stays fresh, and that never shows one thing for another: a failure is no empty list, and nothing of one
// factory or of one person is ever seen by another.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { closeAll, open, refuse, Said, standIn, until, wait } from "./stand-in"

const shop = { project: "shop" }
const page = (...ids: string[]) => ({ items: ids.map((id) => ({ id })), next: null, mark: null })
const idsOf = (got: { data: { items: { id: string }[] } | null }): string[] => (got.data?.items ?? []).map(({ id }) => id)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(closeAll)

describe("an answer", () => {
  it("is loading, then there, and the same question is asked once for all views", async () => {
    const factory = standIn({ "/projects/shop/goals": page("G1") })
    const { calls } = open(factory)
    expect(calls.reads.get("goals.list", shop)).toEqual({ is: "loading", data: null })
    const stops = [1, 2, 3].map(() => calls.reads.watch("goals.list", { ...shop }, () => {}))
    await until(() => calls.reads.get("goals.list", shop).is === "there")
    expect(factory.times("/projects/shop/goals")).toBe(1)
    stops.forEach((stop) => stop())
  })

  it("is failed with its reason, and never an empty list", async () => {
    const factory = standIn({ "/projects/shop/goals": () => refuse(503, "engine-silent", "The engine does not answer.", { retry: 1 }) })
    const { calls } = open(factory)
    const stop = calls.reads.watch("goals.list", shop, () => {})
    await until(() => calls.reads.get("goals.list", shop).is === "failed")
    expect(calls.reads.get("goals.list", shop)).toMatchObject({ is: "failed", data: null, why: { code: "engine-silent" } })
    // It is asked again by itself while somebody looks.
    factory.routes["/projects/shop/goals"] = page("G1")
    await until(() => calls.reads.get("goals.list", shop).is === "there")
    stop()
  })

  it("stays as it was when it cannot be read again, and goes when the thing is gone", async () => {
    let answer: unknown = { id: "G1", title: "One" }
    const factory = standIn({ "/projects/shop/goals/G1": () => answer })
    const { calls } = open(factory)
    const goal = { ...shop, goal: "G1" }
    const stop = calls.reads.watch("goals.get", goal, () => {})
    await until(() => calls.reads.get("goals.get", goal).is === "there" && factory.lines() === 1)
    answer = refuse(500, "broken")
    factory.tell({ type: "goal.changed", id: "G1" })
    await until(() => calls.reads.get("goals.get", goal).is === "old")
    expect(calls.reads.get("goals.get", goal)).toMatchObject({ data: { title: "One" }, why: { code: "broken" } })
    answer = refuse(404, "not-found")
    factory.tell({ type: "goal.changed", id: "G1" })
    await until(() => calls.reads.get("goals.get", goal).is === "failed")
    expect(calls.reads.get("goals.get", goal).data).toBeNull()
    stop()
  })

  it("is not drawn again when nothing of it changed", async () => {
    const factory = standIn({ "/projects/shop/goals": ({ headers }: { headers: Record<string, string> }) => (headers["If-None-Match"] === '"v1"' ? new Said(200, "never") : new Said(200, page("G1"), { ETag: '"v1"' })) })
    const door = factory.door
    factory.door = async (path, init) => ((init?.headers as Record<string, string>)["If-None-Match"] === '"v1"' ? (factory.asked.push({ method: "GET", path: "same" } as never), new Response(null, { status: 304 })) : door(path, init))
    const { calls } = open(factory)
    let drawn = 0
    const stop = calls.reads.watch("goals.list", shop, () => void drawn++)
    await until(() => calls.reads.get("goals.list", shop).is === "there" && factory.lines() === 1)
    const was = calls.reads.get("goals.list", shop)
    factory.tell({ type: "goal.changed" })
    await until(() => factory.times("same") === 1)
    await wait(20)
    expect(calls.reads.get("goals.list", shop)).toBe(was)
    expect(drawn).toBe(1)
    stop()
  })
})

describe("events", () => {
  it("bring what changed, only where it is shown, and only what they touch", async () => {
    let goals = page("G1")
    const factory = standIn({ "/projects/shop/goals": () => goals, "/projects/other/goals": page("O1"), "/people": page("anna"), "/projects/shop/goals/G1": { id: "G1" }, "/projects/shop/goals/G2": { id: "G2" } })
    const { calls } = open(factory)
    const stops = [
      calls.reads.watch("goals.list", shop, () => {}), calls.reads.watch("goals.list", { project: "other" }, () => {}), calls.reads.watch("people.list", {}, () => {}),
      calls.reads.watch("goals.get", { ...shop, goal: "G1" }, () => {}),
    ]
    calls.reads.watch("goals.get", { ...shop, goal: "G2" }, () => {})()
    await until(() => factory.lines() === 1 && calls.reads.get("people.list", {}).is === "there")
    await wait(50)
    const before = factory.asked.length
    goals = page("G2", "G1")
    factory.tell({ type: "goal.created", id: "G2" })
    await until(() => idsOf(calls.reads.get("goals.list", shop) as never).length === 2)
    await wait(1_200)
    // Not the other project, not the people, not the goal that it is not about, and not the one that nobody looks at.
    expect(factory.asked.slice(before).map(({ path }) => path)).toEqual(["/projects/shop/goals"])
    stops.forEach((stop) => stop())
  })

  it("begin at the first answer, so nothing in between is lost", async () => {
    const factory = standIn({ "/projects/shop/goals": page("G1") })
    factory.state.n = 41
    const { calls } = open(factory)
    const stop = calls.reads.watch("goals.list", shop, () => {})
    await until(() => factory.lines() === 1)
    expect(factory.state.from).toEqual(["ev_test_41"])
    stop()
  })

  it("that come while something is asked have it asked once more", async () => {
    let goals = page("G1")
    const factory = standIn({ "/projects/shop/goals": () => goals, "/projects/shop/tasks": page() })
    const { calls } = open(factory)
    const first = calls.reads.watch("tasks.list", shop, () => {})
    await until(() => factory.lines() === 1)
    const slow = factory.door
    let go = (): void => {}
    // The answer is made before the event and arrives after it.
    factory.routes["/projects/shop/goals"] = () => { const then = goals; return new Promise((resolve) => (go = () => resolve(then))) }
    expect(slow).toBe(factory.door)
    const stop = calls.reads.watch("goals.list", shop, () => {})
    await until(() => factory.times("/projects/shop/goals") === 1)
    goals = page("G1", "G2")
    factory.tell({ type: "goal.created", id: "G2" })
    await wait(20)
    go()
    factory.routes["/projects/shop/goals"] = () => goals
    await until(() => idsOf(calls.reads.get("goals.list", shop) as never).length === 2)
    first()
    stop()
  })

  it("many at once ask once", async () => {
    const factory = standIn({ "/projects/shop/tasks": page("T1") })
    const { calls } = open(factory)
    const stop = calls.reads.watch("tasks.list", shop, () => {})
    await until(() => factory.lines() === 1 && factory.times("/projects/shop/tasks") === 1)
    for (let i = 0; i < 200; i++) factory.tell({ type: "task.changed", id: `T${i}` })
    await wait(1_300)
    expect(factory.times("/projects/shop/tasks")).toBe(2)
    stop()
  })

  it("that were missed have everything on screen asked again", async () => {
    const factory = standIn({ "/projects/shop/goals": page("G1") })
    const { calls } = open(factory)
    const stop = calls.reads.watch("goals.list", shop, () => {})
    await until(() => factory.lines() === 1 && factory.times("/projects/shop/goals") === 1)
    factory.gap()
    await until(() => factory.times("/projects/shop/goals") === 2)
    stop()
  })
})

describe("a factory that goes and comes back", () => {
  it("stays readable as it was, and is fresh again without anybody pressing anything", async () => {
    let goals = page("G1")
    const factory = standIn({ "/projects/shop/goals": () => goals, "/projects/shop/tasks": page() })
    const { calls } = open(factory)
    const stop = calls.reads.watch("goals.list", shop, () => {})
    await until(() => factory.lines() === 1 && calls.reads.get("goals.list", shop).is === "there")
    factory.state.down = true
    factory.drop()
    await until(() => calls.status.get().is === "away")
    expect(calls.reads.get("goals.list", shop)).toMatchObject({ is: "old", why: { code: "away" }, data: { items: [{ id: "G1" }] } })
    expect((calls.reads.get("goals.list", shop) as { at: number }).at).toBeGreaterThan(0)
    // Something that was never read says so, and does not go on loading for ever.
    const other = calls.reads.watch("tasks.list", shop, () => {})
    expect(calls.reads.get("tasks.list", shop)).toMatchObject({ is: "failed", why: { code: "away" } })
    goals = page("G1", "G2")
    factory.state.down = false
    calls.tryNow()
    await until(() => calls.reads.get("goals.list", shop).is === "there" && calls.reads.get("tasks.list", shop).is === "there")
    expect(idsOf(calls.reads.get("goals.list", shop) as never)).toEqual(["G1", "G2"])
    expect(calls.status.get().is).toBe("here")
    // It went on from where it was.
    expect(factory.state.from.at(-1)).toBe("ev_test_1")
    stop()
    other()
  })

  it("is not called away for a line that is only opened again", async () => {
    const factory = standIn({ "/projects/shop/goals": page("G1") })
    const { calls } = open(factory)
    const seen: string[] = []
    calls.status.subscribe(() => seen.push(calls.status.get().is))
    const stop = calls.reads.watch("goals.list", shop, () => {})
    await until(() => factory.lines() === 1)
    factory.drop()
    await until(() => factory.state.opened === 2)
    expect(seen).toEqual(["here"])
    stop()
  })

  it("gives its line back when nobody looks any more, and when the window is out of sight", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const factory = standIn({ "/projects/shop/goals": page("G1") })
    const { calls } = open(factory)
    const stop = calls.reads.watch("goals.list", shop, () => {})
    await until(() => factory.lines() === 1)
    const sight = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
    document.dispatchEvent(new Event("visibilitychange"))
    await vi.advanceTimersByTimeAsync(11_000)
    expect(factory.lines()).toBe(0)
    sight.mockReturnValue("visible")
    document.dispatchEvent(new Event("visibilitychange"))
    await until(() => factory.lines() === 1)
    stop()
    await vi.advanceTimersByTimeAsync(11_000)
    expect(factory.lines()).toBe(0)
    vi.useRealTimers()
  })
})

describe("a long list", () => {
  it("comes in parts, and is read again as one", async () => {
    let all = Array.from({ length: 120 }, (_, i) => ({ id: `T${i}` }))
    const factory = standIn({ "/projects/shop/tasks": ({ path }: { path: string }) => {
      const query = new URLSearchParams(path.split("?")[1]), from = Number(query.get("after") ?? 0), to = from + Number(query.get("limit"))
      return { items: all.slice(from, to), next: to < all.length ? String(to) : null, mark: null }
    } })
    const { calls } = open(factory)
    const input = { ...shop, limit: 50 }
    const now = () => calls.reads.getList("tasks.list", input)
    const stop = calls.reads.watchList("tasks.list", input, () => {})
    await until(() => now().data?.items.length === 50 && factory.lines() === 1)
    expect(now().data!.more).toBe(true)
    calls.reads.more("tasks.list", input)
    await until(() => now().data!.items.length > 50)
    calls.reads.more("tasks.list", input)
    await until(() => !now().data!.more)
    expect(now().data!.items).toHaveLength(120)
    // Something new at the beginning moves every part. Nothing may be there twice or be left out.
    all = [{ id: "new" }, ...all]
    factory.tell({ type: "task.changed", id: "new" })
    await until(() => now().data!.items.length === 121)
    expect(new Set(now().data!.items.map(({ id }) => id)).size).toBe(121)
    stop()
  })
})

describe("several factories", () => {
  it("with the same ids never mix, one slow, one away", async () => {
    const names = ["garden", "studio", "old"]
    const all = names.map((name, i) => {
      const factory = standIn({ "/projects/shop/goals": () => page(`${name} ${factory.state.n}`), "POST /projects/shop/goals": ({ body }: { body: { title: string } }) => ({ id: body.title }) })
      factory.state.slow = i * 15
      return { name, factory, ...open(factory, name, `token of ${name}`) }
    })
    all[2]!.factory.state.down = true
    const stops = all.map(({ calls }) => calls.reads.watch("goals.list", shop, () => {}))
    await until(() => all.slice(0, 2).every(({ factory, calls }) => factory.lines() === 1 && calls.reads.get("goals.list", shop).is === "there"))
    for (let i = 0; i < 40; i++) {
      const { name, factory, calls } = all[i % 2]!
      factory.tell({ type: "goal.changed", id: "G1" })
      if (i > 30) void calls.change("goals.create", { ...shop, title: `${name} ${i}` })
      await wait(3)
    }
    await wait(1_300)
    for (const { name, factory, calls } of all.slice(0, 2)) {
      const got = calls.reads.get("goals.list", shop)
      expect(idsOf(got as never)[0]).toMatch(new RegExp(`^${name} `))
      expect(factory.asked.every(({ token }) => token === `token of ${name}`)).toBe(true)
      expect(factory.asked.filter(({ method }) => method === "POST").every(({ body }) => String(body.title).startsWith(name))).toBe(true)
      expect(calls.status.get().is).toBe("here")
    }
    await until(() => all[2]!.calls.status.get().is === "away")
    stops.forEach((stop) => stop())
  })
})

describe("another person", () => {
  it("sees nothing of the one before, also not what was still on its way", async () => {
    const factory = standIn({ "/projects/shop/goals": ({ token }: { token: string }) => page(`of ${token}`) })
    factory.state.slow = 60
    const { calls, login } = open(factory, "here", "anna")
    const stop = calls.reads.watch("goals.list", shop, () => {})
    await until(() => factory.asked.length === 1)
    login.set({ token: "ben" })
    expect(calls.reads.get("goals.list", shop).is).toBe("loading")
    await until(() => calls.reads.get("goals.list", shop).is === "there")
    await wait(80)
    expect(idsOf(calls.reads.get("goals.list", shop) as never)).toEqual(["of ben"])
    login.set({ token: null })
    expect(calls.reads.get("goals.list", shop)).toEqual({ is: "loading", data: null })
    expect(calls.status.get().is).toBe("unknown")
    stop()
  })

  it("who has not signed in yet asks nothing, and then everything", async () => {
    const factory = standIn({ "/projects/shop/goals": page("G1") })
    const { calls, login } = open(factory, "here", null)
    const stop = calls.reads.watch("goals.list", shop, () => {})
    await wait(30)
    expect(factory.asked).toEqual([])
    login.set({ token: "anna" })
    await until(() => calls.reads.get("goals.list", shop).is === "there")
    stop()
  })

  it("has to sign in when the factory does not know the sign-in any more", async () => {
    const factory = standIn({ "/projects/shop/goals": () => refuse(401, "signed-out") })
    const { calls, ended } = open(factory)
    const stop = calls.reads.watch("goals.list", shop, () => {})
    await until(() => ended.length > 0)
    expect(ended).toEqual(["t"])
    stop()
  })
})
