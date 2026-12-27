// A factory by its address or by a link that somebody sent, with a stand-in for the native layer. What lets people in stands in
// the link, so the link itself is never on the screen.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import type { AddReply, AddStep, Connect } from "../factories/connect"
import { Steps } from "../factories/Steps"

const SECRET = "A1b2C3d4E5f6G7h8I9j0Kl"
const LINK = `https://studio.example.com:8443/join#v=1&f=${"A".repeat(43)}&i=AB3D&s=${SECRET}`
const words = (): string => document.body.textContent ?? ""
const press = (name: string): void => void fireEvent.click(screen.getByRole("button", { name }))

function walk(typed: string, ...steps: object[]) {
  const replies: AddReply[] = []
  let go: (step: AddStep) => void = () => undefined
  const next = (): Promise<AddStep> => new Promise((done) => (go = done))
  const way = { start: next, reply: (_: string, reply: AddReply) => (replies.push(reply), next()), cancel: async () => undefined } as unknown as Connect
  const done = vi.fn()
  render(<Steps connect={way} typed={typed} onDone={done} onClose={() => undefined} onAnother={() => undefined} />)
  return { replies, done, step: () => go({ attempt: "a1", ...steps.shift()! } as AddStep) }
}
afterEach(cleanup)

it("is asked who it is, says what the link is for, and lets in after a press", async () => {
  const { replies, done, step } = walk(LINK, { step: "invited", address: "studio.example.com:8443", factoryName: "Studio", as: "Ben", role: "member", by: "Anna" }, { step: "approval", factoryName: "Studio" }, { step: "done", connection: "c1" })
  expect(words()).toContain("studio.example.com:8443 is asked who it is.")
  expect(words()).not.toContain("ssh")
  step()
  await screen.findByText("Studio lets you in")
  expect(words()).toMatch(/studio\.example\.com:8443.*Anna.*Ben\./)
  press("Go in")
  step()
  await screen.findByText("An owner has to let you in")
  press("Look again")
  step()
  await waitFor(() => expect(done).toHaveBeenCalledWith("c1"))
  expect(replies).toEqual([{ go: true }, { go: true }])
})

it("never shows the link in what went wrong", async () => {
  for (const why of ["certificate", "no-daychain", "server-silent", "not-proven", "other-factory", "code-ended"]) {
    const { step } = walk(LINK, { step: "problem", why })
    expect(words()).not.toContain(SECRET)
    step()
    await waitFor(() => expect(document.querySelector("h2")?.textContent).toBeTruthy())
    expect(words(), why).not.toMatch(/join#|v=1|AB3D/)
    cleanup()
  }
})
