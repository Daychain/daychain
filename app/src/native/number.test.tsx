// The number in the menu bar and the list at Home, while two devices answer at the same time. They have to say the same, every time
// that nothing is on its way any more, and no older number may come after a newer one.

import { act, cleanup, render } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useWaiting as useThings } from "../ask/waiting"
import { callsOf } from "../calls"
import { routesOf, standIn, until, wait } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { factories } from "../here"
import { useFactories } from "../home/places"
import { link } from "../native-link"
import { useCounting } from "../waiting"
import "../tab-types"

const COUNT = 20
const question = (n: number) => ({ id: `Q${n}`, project: "shop", title: `Question ${n}`, says: "", options: [], opened: n, kind: "question", needs: "member", class: "promise", answered: null })
const first = factories.get()
let there: ReturnType<typeof standIn>
let factory: Factory
let bar: number[]
let unlink = (): void => undefined

function Home() {
  useCounting()
  const { here } = useFactories()
  const { things } = useThings(here)
  return <output>{things.length}</output>
}
const atHome = (): number => Number(document.querySelector("output")!.textContent)

beforeEach(async () => {
  let open = Array.from({ length: COUNT }, (_, i) => question(i + 1))
  there = standIn({
    ...routesOf({ shop: { name: "Shop" } }),
    "/questions": async () => {
      const items = open
      // One answer of a service takes longer than the next, so an older one can come later.
      await wait(Math.random() * 12)
      return { items, next: null, mark: null }
    },
  })
  answer = (id) => {
    open = open.filter((each) => each.id !== id)
    there.tell({ type: "question.answered", id })
  }
  factory = createFactory({ id: "f", name: "This factory", where: "", door: there.door, login: { token: "t" } })
  factories.set([factory])
  bar = []
  vi.stubGlobal("__TAURI_INTERNALS__", {
    transformCallback: () => 1,
    invoke: async (name: string, form: { factories?: { waiting: number }[] }) => {
      if (name === "desktop_info") return { version: "1", system: "macOS", processor: "arm64", window: { main: true, zoom: 1 }, choices: { login: "off", menu_bar: true, key: null }, notices: { quiet: null, off: [], sound: false }, updates: false, calls: [] }
      if (name === "status_show") bar.push(form.factories!.reduce((sum, { waiting }) => sum + waiting, 0))
      return null
    },
  })
  vi.spyOn(console, "error").mockImplementation(() => {})
  await act(async () => void render(<Home />))
  unlink = await link(1)
})
afterEach(() => {
  unlink()
  cleanup()
  callsOf(factory).stop()
  factory.stop()
  factories.set(first)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
let answer: (id: string) => void

it("is the same after twenty answers from two devices", async () => {
  await until(() => atHome() === COUNT && bar.at(-1) === COUNT)
  // One after the other, each heard before the next.
  for (let n = 1; n <= 6; n++) {
    answer(`Q${n}`)
    await until(() => atHome() === COUNT - n && bar.at(-1) === COUNT - n)
  }
  // Both devices at once, faster than anything can be read.
  const device = async (ids: number[]): Promise<void> => {
    for (const n of ids) {
      answer(`Q${n}`)
      await wait(Math.random() * 8)
    }
  }
  await Promise.all([device([7, 9, 11, 13, 15, 17, 19]), device([8, 10, 12, 14, 16, 18, 20])])
  await until(() => atHome() === 0 && bar.at(-1) === 0)
  await wait(80)
  expect([atHome(), bar.at(-1)]).toEqual([0, 0])
  // From the first time that it is known it never goes up, because nothing new was asked.
  const known = bar.slice(bar.indexOf(COUNT))
  expect(known.every((n, i) => i === 0 || n <= known[i - 1]!), known.join(" ")).toBe(true)
}, 20_000)
