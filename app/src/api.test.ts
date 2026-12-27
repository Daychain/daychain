import { describe, expect, it } from "vitest"
import { createApi } from "./api"

type Call = { url: string; init: RequestInit }

function fake(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  const fetcher = async (url: string, init?: RequestInit) => {
    const call = { url, init: init ?? {} }
    calls.push(call)
    return respond(call)
  }
  return { calls, api: createApi(() => "secret", fetcher) }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

describe("createApi", () => {
  it("sends the token and returns the data", async () => {
    const { api, calls } = fake(() => json([]))
    expect(await api.workstreams()).toEqual({ ok: true, data: [] })
    expect(calls[0]?.url).toBe("/api/workstreams")
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe("Bearer secret")
  })

  it("leaves the token out where the contract says so", async () => {
    const { api, calls } = fake(() => json({ ok: true }))
    await api.health()
    await api.pairClaim("ABCD2345", "Phone")
    for (const call of calls) expect((call.init.headers as Record<string, string>).Authorization).toBeUndefined()
    expect(calls[1]?.init.body).toBe('{"code":"ABCD2345","label":"Phone"}')
  })

  it("sends every write as JSON, also one with nothing to say", async () => {
    const { api, calls } = fake(() => json({ ok: true }))
    await api.revokeToken("tok-1")
    await api.pairStart()
    await api.stopChat("s1")
    await api.confirmProposal("p1")
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ["DELETE", "/api/tokens/tok-1"],
      ["POST", "/api/pair/start"],
      ["POST", "/api/chat/sessions/s1/stop"],
      ["POST", "/api/proposals/p1/confirm"],
    ])
    for (const call of calls) {
      expect((call.init.headers as Record<string, string>)["Content-Type"]).toBe("application/json")
      expect(call.init.body).toBe("{}")
    }
  })

  it("escapes ids and builds the query", async () => {
    const { api, calls } = fake(() => json({ items: [], more: false }))
    await api.messages("a b", { thread: "T1/2", limit: 50 })
    await api.attention("w", true)
    await api.task("w", "T1-05.1?x")
    expect(calls.map((c) => c.url)).toEqual([
      "/api/workstreams/a%20b/messages?thread=T1%2F2&limit=50",
      "/api/workstreams/w/attention?open=1",
      "/api/workstreams/w/tasks/T1-05.1%3Fx",
    ])
  })

  it("turns the service's error into a result", async () => {
    const { api } = fake(() => json({ error: "Only an owner can confirm." }, 403))
    expect(await api.confirmProposal("p1")).toEqual({ ok: false, status: 403, error: "Only an owner can confirm." })
  })

  it("gives a plain sentence when the error has no body", async () => {
    const { api } = fake(() => new Response("oops", { status: 502 }))
    expect(await api.me()).toEqual({ ok: false, status: 502, error: "The service had a problem. Try again." })
  })

  it("never throws when the network fails", async () => {
    const { api } = fake(() => {
      throw new TypeError("failed to fetch")
    })
    expect(await api.sendChat("s1", "hello")).toEqual({ ok: false, status: 0, error: "The service cannot be reached." })
  })
})
