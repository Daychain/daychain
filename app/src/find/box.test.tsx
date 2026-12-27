import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it } from "vitest"
import { FactoryContext, here } from "../here"
import { Finder } from "./box"

afterEach(cleanup)

it("takes what is typed before its code is there, and hands it over once", async () => {
  const box = () =>
    render(
      <FactoryContext value={here}>
        <Finder onDone={() => {}} onOpen={() => {}} />
      </FactoryContext>,
    )
  const first = box()
  const plain = screen.getByRole("textbox", { name: "Find or do anything" })
  expect(document.activeElement).toBe(plain)
  fireEvent.change(plain, { target: { value: "bas" } })
  const whole = await screen.findByRole("combobox", undefined, { timeout: 10_000 })
  expect((whole as HTMLInputElement).value).toBe("bas")
  expect(document.activeElement).toBe(whole)
  first.unmount()
  box()
  expect((screen.getByRole("combobox") as HTMLInputElement).value).toBe("")
}, 20_000)
