import { cleanup, render, screen } from "@testing-library/react"
import { Component, type ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { fetchEarly, soon } from "./soon"

class Around extends Component<{ children: ReactNode }, { broke: boolean }> {
  override state = { broke: false }
  static getDerivedStateFromError = () => ({ broke: true })
  override render = () => (this.state.broke ? "It could not be loaded" : this.props.children)
}
const Page = ({ name }: { name: string }) => <p>Hello {name}</p>
const waiting = { shape: "page", what: "Home" } as const

describe("a page that comes with the first visit", () => {
  afterEach(cleanup)
  afterEach(() => vi.restoreAllMocks())

  it("stands well before the 300 ms that React would hold it back, and at once the next time", async () => {
    // React would hold back every one of them. A busy computer only holds back some, so the quickest says it.
    let quickest = Infinity
    for (let i = 0; i < 8 && quickest >= 200; i++) {
      const load = vi.fn(async () => Page)
      const View = soon(load, waiting)
      const from = performance.now()
      const first = render(<View name="Anna" />)
      await screen.findByText("Hello Anna", undefined, { interval: 5 })
      quickest = Math.min(quickest, performance.now() - from)
      first.unmount()
      const next = render(<View name="Ben" />)
      expect(screen.getByText("Hello Ben")).toBeTruthy()
      expect(load).toHaveBeenCalledTimes(1)
      next.unmount()
    }
    expect(quickest).toBeLessThan(200)
  })

  it("is there at once when it was fetched early, and stands empty until then", async () => {
    let come = (_: typeof Page): void => {}
    const View = soon(() => new Promise<typeof Page>((resolve) => (come = resolve)), null, "early")
    const before = render(<View name="Anna" />)
    expect(before.container.textContent).toBe("")
    before.unmount()
    const all = fetchEarly()
    come(Page)
    await all
    render(<View name="Ben" />)
    expect(screen.getByText("Hello Ben")).toBeTruthy()
  })

  it("leaves what cannot be loaded to the place around it, and tries again the next time", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const load = vi.fn<() => Promise<typeof Page>>().mockRejectedValueOnce(new Error("no line")).mockResolvedValue(Page)
    const View = soon(load, waiting)
    const first = render(<Around><View name="Anna" /></Around>)
    await screen.findByText("It could not be loaded")
    first.unmount()
    render(<Around><View name="Anna" /></Around>)
    await screen.findByText("Hello Anna")
  })
})
