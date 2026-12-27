// For the tests of this page: the whole page against a small made-up factory that keeps what is changed.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { expect } from "vitest"
import { callsOf, type Name } from "../calls"
import { Said, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { factories, FactoryContext } from "../here"
import type { ScreenProps } from "../tabs"
import { ui } from "../ui"
import { form, PART, sheet, type Part } from "./asked"
import { FactoryPage } from "./FactoryPage"
import { page, TOLD, wishFactory } from "./samples"

export const no = (status: number, code: string, detail: string): Said => new Said(status, { code, title: code, detail, next: "", retry: null, request: "rq_1" })
/** What a dry run says. */
export const trial = (would: string[], more: object = {}) => ({ would, possible: true, checked: true, problem: null, asks: false, costs: null, files: [], ...more })
/** What a factory can do today. */
export const TODAY = [
  "settings.list", "settings.get", "settings.set", "settings.reset", "parts.list", "parts.get", "parts.create", "parts.change", "parts.remove", "parts.eject", "agents.list", "skills.used", "memory.find", "memory.get", "memory.write", "memory.retire",
  "library.list", "library.save", "library.remove", "library.use", "history.list", "history.back", "work.pause", "work.resume", "lessons.list",
] satisfies string[]
/** What somebody may who only looks. */
export const LOOKS: string[] = TODAY.filter((name) => /\.(list|find|get|used)$/.test(name))

type Options = { may?: string[]; role?: string; part?: Part; /** Answers that go before those of the made-up factory. */ routes?: Record<string, unknown> }
let made: Factory[] = []
const before = factories.get()

export function openPage({ may = TODAY, role = "owner", part, routes = {} }: Options = {}) {
  const { has, answer } = wishFactory(no)
  const told = structuredClone(TOLD) as (typeof TOLD)[number][]
  const project = { id: "shop", name: "Garden shop", state: "running", holds: [], can: may }
  const service = standIn({
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role }, may, asks: [] },
    "/about": { name: "Garden", key: "k", version: "0.4.0", zone: "Europe/Stockholm", can: may },
    "/status": { words: "", mark: "", name: "Garden", projects: [project] },
    "/projects": page([project]),
    "/projects/shop": project,
    "/settings": () => page(told),
    ...Object.fromEntries(["/parts", "/history", "/library", "/asks", "/imports", "/models", "/projects/shop/agents", "/projects/shop/memory", "/projects/shop/skills/used", "/projects/shop/lessons", "/projects/shop/goals", "/projects/shop/tasks"].map((path) => [path, page()])),
    ...routes,
  })
  const door = service.door
  const plain = new Set(Object.keys(routes))
  const factory = createFactory({
    id: `h${made.length}`, name: "Garden", where: "127.0.0.1:4180", login: { token: "t" },
    door: (path, init) => {
      const short = path.replace("/api/v1", ""), method = init?.method ?? "GET"
      const at = short.split("?")[0]!
      if (at.startsWith("/wishes") && !plain.has(at) && !plain.has(`${method} ${at}`)) service.routes[`${method} ${short}`] = answer
      return door(path, init)
    },
  })
  made.push(factory)
  act(() => factories.set([factory]))
  if (part) factory.memory.setPick(PART, part)
  render(
    <FactoryContext value={factory}>
      <FactoryPage {...({ project: "shop", arg: "", tabId: "factory" } as unknown as ScreenProps)} />
    </FactoryContext>,
  )
  return { service, has, told, factory }
}
/** After each test: nothing of it stays. */
export function closePage(): void {
  cleanup()
  for (const factory of made) callsOf(factory).stop()
  made = []
  act(() => (sheet.set(null), form.set(null)))
  ui.set((state) => ({ ...state, question: null }))
  factories.set(before)
  localStorage.clear()
  sessionStorage.clear()
}

const FEW = { timeout: 4_000, interval: 10 }
const words = (): string => document.body.textContent ?? ""
export const seen = (text: string | RegExp) => waitFor(() => expect(screen.queryAllByText(text).length, `"${text}" in: ${words()}`).toBeGreaterThan(0), FEW)
export async function press(name: string | RegExp, role = "button", inside: HTMLElement = document.body): Promise<void> {
  const find = (): HTMLElement => within(inside).getAllByRole(role, { name })[0]!
  await waitFor(() => expect(find(), String(name)).not.toHaveProperty("disabled", true), FEW)
  await act(async () => void fireEvent.click(find()))
}
export async function write(label: string | RegExp, value: string): Promise<void> {
  await waitFor(() => screen.getAllByLabelText(label), FEW)
  act(() => void fireEvent.change(screen.getAllByLabelText(label).at(-1)!, { target: { value } }))
}
/** What was really asked for, without the dry runs before it. */
export const sent = (service: ReturnType<typeof standIn>, path: string): unknown[] => service.asked.filter((each) => each.method === "POST" && each.path === path && !("Daychain-Try" in each.headers)).map(({ body }) => body)
export type { Name }
