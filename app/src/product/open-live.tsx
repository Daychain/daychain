// For the tests of these pages: one of them open against a made-up product that is live and keeps what is changed.

import { act, render } from "@testing-library/react"
import { callsOf } from "../calls"
import { Said, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { factories, FactoryContext } from "../here"
import type { ScreenProps } from "../tabs"
import { liveFactory, SOON } from "./samples"

const ALL = Object.keys(SOON).filter((name) => name !== "factory.move")
/** What a member may do. */
export const MEMBER = ALL.filter((name) => !SOON[name as keyof typeof SOON].endsWith("owner"))
const page = (items: unknown[] = []) => ({ items, next: null, mark: null })

type Options = {
  arg?: string
  may?: readonly string[]
  role?: string
  /** Answers that go before those of the made-up product. */
  routes?: Record<string, unknown>
  pace?: number
  asks?: readonly string[]
  /** What the made-up trial of a call answers. */
  trial?: (path: string) => object | null
}
let made: Factory[] = []

export function openLive(Page: (props: ScreenProps) => unknown, { arg = "", may = ALL, role = "owner", routes = {}, pace = 0, asks = [], trial }: Options = {}) {
  const live = liveFactory({ said: (status, body) => new Said(status, body), pace, asks })
  const project = { id: "shop", name: "Garden shop", state: "running", holds: [], can: may, branch: "daychain/main" }
  const service = standIn({
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role }, may, asks },
    "/status": { words: "", mark: "", name: "Garden", projects: [project] },
    "/projects": page([project]),
    "/projects/shop": project,
    ...Object.fromEntries(["/jobs", "/asks", "/records", "/projects/shop/goals", "/projects/shop/signals", "/projects/shop/improvements"].map((path) => [path, page()])),
    ...routes,
  })
  const asDoor = service.door
  const plain = { ...service.routes }
  const door = (path: string, init?: RequestInit) => {
    const short = path.replace("/api/v1", "")
    const key = `${init?.method ?? "GET"} ${short}`
    if ("Daychain-Try" in ((init?.headers ?? {}) as Record<string, string>)) {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      return Promise.resolve(Response.json({ would: live.would({ method: "POST", path: short, body }), possible: true, checked: true, problem: null, asks: asks.length > 0, costs: null, files: [], ...trial?.(short) }))
    }
    // What the test says goes first, then the made-up product.
    if (!(key in plain) && !(short in plain) && !(short.split("?")[0]! in plain)) service.routes[key] = (asked: Parameters<typeof live.answer>[0]) => live.answer(asked) ?? new Said(404, { code: "not-found", title: "", detail: "It is not there.", next: "", retry: null, request: "" })
    return asDoor(path, init)
  }
  const factory = createFactory({ id: `live${made.length}`, name: "Garden", where: "127.0.0.1:4180", door, login: { token: "t" } })
  factory.app.set((state) => ({ ...state, me: { user: { id: "anna", name: "Anna", role } } as never }))
  made.push(factory)
  act(() => factories.set([factory]))
  const Room = Page as (props: ScreenProps) => React.ReactNode
  render(
    <FactoryContext value={factory}>
      <Room project="shop" arg={arg} tabId={`live${made.length}`} />
    </FactoryContext>,
  )
  return { service, factory, ...live }
}

/** Before the rooms are closed: no line goes on after its test. */
export function closeLive(): void {
  for (const factory of made) callsOf(factory).stop()
  made = []
}
