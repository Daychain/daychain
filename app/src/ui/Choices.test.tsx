import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { Choices, Segments, Switch } from "./Choices"

afterEach(cleanup)

function Answers({ off = false }) {
  const [value, setValue] = useState<string | null>(null)
  return <Choices label="What does it cost?" value={value} onChoose={setValue} off={off} keys={2} of={[{ id: "half", title: "Half" }, { id: "none", title: "Nothing" }, { id: "other", title: "Something else", inside: <input aria-label="Your answer" /> }]} />
}
const radio = (name: RegExp) => screen.getByRole("radio", { name })
const chosen = () => screen.getAllByRole("radio").filter((each) => each.getAttribute("aria-checked") === "true").map((each) => each.textContent)

describe("answers to choose from", () => {
  it("has nothing chosen before a person chose, and one stop for the Tab key", () => {
    render(<Answers />)
    expect(chosen()).toEqual([])
    expect(screen.getAllByRole("radio").map((each) => each.tabIndex)).toEqual([0, -1, -1])
  })

  it("goes round with the arrow keys", () => {
    render(<Answers />)
    fireEvent.keyDown(radio(/Half/), { key: "ArrowUp" })
    expect(chosen()).toEqual(["Something else"])
    fireEvent.keyDown(radio(/Something else/), { key: "ArrowDown" })
    expect(chosen()).toEqual(["1Half"])
  })

  it("leaves the arrow keys to a field inside an answer", () => {
    render(<Answers />)
    fireEvent.click(radio(/Something else/))
    fireEvent.keyDown(screen.getByLabelText("Your answer"), { key: "ArrowUp" })
    expect(chosen()).toEqual(["Something else"])
  })

  it("can be read but not chosen when it is off", () => {
    render(<Answers off />)
    fireEvent.click(radio(/Half/))
    expect(chosen()).toEqual([])
  })
})

it("segments and a switch say which one is on", () => {
  const seen: unknown[] = []
  render(
    <>
      <Segments label="Which" of={[{ id: "a", name: "Waits", count: 4 }, { id: "b", name: "Answered", count: 0 }]} value="a" onChoose={(id) => seen.push(id)} />
      <Switch label="Tell me" on={false} onTurn={(on) => seen.push(on)} />
    </>,
  )
  expect(radio(/Waits 4/).getAttribute("aria-checked")).toBe("true")
  expect(radio(/Answered/).textContent).toBe("Answered")
  fireEvent.keyDown(radio(/Waits/), { key: "ArrowRight" })
  fireEvent.click(screen.getByRole("switch", { name: "Tell me" }))
  expect(seen).toEqual(["b", true])
})
