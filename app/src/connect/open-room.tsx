// For the tests of these pages: one of them open against a made-up factory that keeps what is changed.

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { expect } from "vitest"
import { callsOf } from "../calls"
import { Said, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { factories, FactoryContext } from "../here"
import type { ScreenProps } from "../tabs"
import { ui } from "../ui"
import { automation, connection, door, looking, making, putting, secret } from "./asked"
import { connectFactory, isSoon, SOON } from "./samples"

const no = (status: number, code: string, detail: string): Said => new Said(status, { code, title: code, detail, next: "", retry: null, request: "rq_1" })
const page = (items: unknown[] = []) => ({ items, next: null, mark: null })
const ALL = Object.keys(SOON)
/** What a member may do, and what a viewer may. */
export const MEMBER = ALL.filter((name) => !/\.(add|change|allow|remove|look|install|update|switch|prepare|sign_in|create)$/.test(name))
export const VIEWER = ALL.filter((name) => /\.(list|find|get|runs)$/.test(name))

let made: Factory[] = []
type Options = { may?: string[]; role?: string; /** Answers that go before those of the made-up factory. */ routes?: Record<string, unknown>; projects?: string[]; /** This app runs the factory itself. */ own?: boolean }

export function openRoom(Page: (props: ScreenProps) => unknown, { may = ALL, role = "owner", routes = {}, projects = ["shop"], own = false }: Options = {}) {
  const { has, answer } = connectFactory(no)
  const can = [...may, "inlets.list", "webhooks.list", "settings.list", ...(role === "owner" ? ["settings.set", "inlets.create", "webhooks.create", "webhooks.change"] : [])]
  const all = projects.map((id) => ({ id, name: id === "shop" ? "Garden shop" : "Booking page", state: "running", holds: [], can }))
  const service = standIn({
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role }, may: can, asks: [] },
    "/status": { words: "", mark: "", name: "Garden", projects: all },
    "/projects": page(all),
    ...Object.fromEntries(all.map((each) => [`/projects/${each.id}`, each])),
    ...Object.fromEntries(["/settings", "/asks", "/records", "/inlets", "/webhooks"].map((path) => [path, page()])),
    ...routes,
  })
  // What the test says goes first, then the made-up factory, then the routes of every factory.
  const asDoor = service.door
  const plain = { ...service.routes }
  const known = (key: string, path: string): boolean => key in plain || path in plain || path.split("?")[0]! in plain
  const door = (path: string, init?: RequestInit) => {
    const short = path.replace("/api/v1", "")
    const method = init?.method ?? "GET"
    if (isSoon(short) && !known(`${method} ${short}`, short)) service.routes[`${method} ${short}`] = (asked: Parameters<typeof answer>[0]) => answer(asked) ?? no(404, "not-found", "")
    return asDoor(path, init)
  }
  const factory = createFactory({ id: `c${made.length}`, name: "Garden", where: "127.0.0.1:4180", door, login: { token: "t" } })
  made.push(factory)
  if (own) act(() => factories.set([factory]))
  const Room = Page as (props: ScreenProps) => React.ReactNode
  render(
    <FactoryContext value={factory}>
      <Room {...({ project: "shop", arg: "", tabId: `c${made.length}` } as ScreenProps)} />
    </FactoryContext>,
  )
  return { service, has, factory }
}
/** After each test: nothing of it stays. */
export function closeRooms(): void {
  cleanup()
  for (const factory of made) callsOf(factory).stop()
  made = []
  act(() => [automation, connection, door, looking, making, putting, secret].forEach((store) => (store as typeof automation).set(null)))
  ui.set((state) => ({ ...state, question: null }))
  localStorage.clear()
  sessionStorage.clear()
}

const FEW = { timeout: 4_000, interval: 10 }
const words = (): string => document.body.textContent ?? ""
export const seen = (text: string | RegExp) => waitFor(() => expect(screen.queryAllByText(text).length, `"${text}" in: ${words()}`).toBeGreaterThan(0), FEW)
export const button = (name: string | RegExp): HTMLElement => screen.getByRole("button", { name })
export async function press(name: string | RegExp, role = "button"): Promise<void> {
  await waitFor(() => screen.getByRole(role, { name }), FEW)
  await act(async () => void fireEvent.click(screen.getByRole(role, { name })))
}
/** Opens the line of a list that has this title. */
export async function line(title: string): Promise<void> {
  const find = (): HTMLElement | undefined => screen.queryAllByText(title).map((each) => each.closest<HTMLElement>("button.row")).find((each) => each !== null) ?? undefined
  await waitFor(() => expect(find(), `no line "${title}" in: ${words()}`).toBeTruthy(), FEW)
  await act(async () => void fireEvent.click(find()!))
}
export const write = (label: string | RegExp, value: string): void => act(() => void fireEvent.change(screen.getByLabelText(label), { target: { value } }))
export const sent = (service: ReturnType<typeof standIn>, path: string): unknown[] => service.asked.filter((each) => each.method === "POST" && each.path === path && !("Daychain-Try" in each.headers)).map(({ body }) => body)
/** Presses the yes of the question that stands over the page. The frame draws it, so here it is taken from its store. */
export async function answerYes(): Promise<string> {
  const { question } = ui.get()
  expect(question, "nothing is asked").toBeTruthy()
  await act(async () => void question!.run())
  return `${question!.title} ${question!.text}`
}
