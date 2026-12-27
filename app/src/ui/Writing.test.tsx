import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { mentionAt } from "./Mentions"
import { Writing } from "./Writing"

afterEach(cleanup)

const sent = vi.fn()
const vault = vi.fn()
function Talk({ off, sending, given = "" }: { off?: string; sending?: boolean; given?: string }) {
  const [text, setText] = useState(given)
  const [files, setFiles] = useState<File[]>([])
  const team = [{ id: "coder-1", name: "Mara" }, { id: "coder-2", name: "Max" }]
  return <Writing asks="Say something" reader="Mara reads it" value={text} onChange={setText} onSend={() => sent(text, files.map((file) => file.name))} files={files} onFiles={setFiles} mention={(words) => team.filter(({ name }) => name.toLowerCase().startsWith(words.toLowerCase()))} onVault={vault} off={off} sending={sending} />
}
const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Say something" })
const type = (text: string) => fireEvent.change(field(), { target: { value: text, selectionStart: text.length } })
const enter = (more = {}) => fireEvent.keyDown(field(), { key: "Enter", ...more })
afterEach(() => (sent.mockClear(), vault.mockClear()))

describe("the field to write in", () => {
  it("sends with Enter, and not with Shift, not while a word is composed and not when it is empty", () => {
    render(<Talk />)
    enter()
    type("Hello")
    enter({ shiftKey: true })
    enter({ isComposing: true })
    enter({ keyCode: 229 })
    expect(sent).not.toHaveBeenCalled()
    enter()
    expect(sent).toHaveBeenCalledExactlyOnceWith("Hello", [])
  })

  it("keeps the text until who shows it takes it away", () => {
    render(<Talk given="Hello" />)
    enter()
    expect(field().value).toBe("Hello")
  })

  it("says who reads it, or why nothing can be sent, and sends nothing then", () => {
    const { rerender } = render(<Talk given="Hello" />)
    const said = () => document.getElementById(field().getAttribute("aria-describedby")!)!.textContent
    expect(said()).toBe("Mara reads it")
    rerender(<Talk given="Hello" off="Harbour does not answer." />)
    expect(said()).toBe("Harbour does not answer.")
    enter()
    fireEvent.click(screen.getByRole("button", { name: "Send" }))
    rerender(<Talk given="Hello" sending />)
    enter()
    expect(sent).not.toHaveBeenCalled()
  })

  it("never sends what looks like a key, says so and leads to the vault", () => {
    // Made of pieces, so that nothing here looks like a key to the check of the repository.
    render(<Talk given={`it is ${["sk", "ant", "api03", "x1Y2z3Qw7Er9Tt5Zu8Io0Pa4Sd6Fg2Hj1K"].join("-")}`} />)
    enter()
    expect(sent).not.toHaveBeenCalled()
    expect(screen.getByRole("alert").textContent).toContain("looks like a key")
    fireEvent.click(screen.getByRole("button", { name: "Put it in the vault" }))
    expect(vault).toHaveBeenCalledTimes(1)
    type("it is in the vault now")
    expect(screen.queryByRole("alert")).toBeNull()
    enter()
    expect(sent).toHaveBeenCalledTimes(1)
  })

  it("takes files by dropping and pasting, and a file alone is enough to send", () => {
    render(<Talk />)
    const file = (name: string) => new File(["x"], name, { type: "image/png" })
    fireEvent.drop(field().form!, { dataTransfer: { types: ["Files"], files: [file("one.png")] } })
    fireEvent.paste(field(), { clipboardData: { files: [file("two.png")] } })
    fireEvent.click(screen.getByRole("button", { name: "Take away one.png" }))
    enter()
    expect(sent).toHaveBeenCalledExactlyOnceWith("", ["two.png"])
  })
})

describe("naming somebody", () => {
  it("knows an @ at the start of a word and none in an address", () => {
    expect([mentionAt("Hello @Ma", 9), mentionAt("@", 1), mentionAt("me@home", 7), mentionAt("@Mara did", 9), mentionAt("Hello @Ma there", 9)]).toEqual(["Ma", "", null, null, "Ma"])
  })

  it("chooses with the arrow keys and Enter, writes the name and sends nothing", async () => {
    render(<Talk />)
    type("Ask @m")
    expect(screen.getAllByRole("option").map((each) => each.textContent)).toEqual(["Mara", "Max"])
    fireEvent.keyDown(field(), { key: "ArrowDown" })
    expect(document.getElementById(field().getAttribute("aria-activedescendant")!)!.textContent).toBe("Max")
    enter()
    expect(field().value).toBe("Ask @Max ")
    expect(sent).not.toHaveBeenCalled()
    expect(screen.queryByRole("listbox")).toBeNull()
    await act(() => new Promise<void>((done) => requestAnimationFrame(() => done())))
    expect(document.activeElement).toBe(field())
  })

  it("Escape makes the @ a letter, and Enter sends again", () => {
    render(<Talk />)
    type("Ask @m")
    fireEvent.keyDown(field(), { key: "Escape" })
    expect(screen.queryByRole("listbox")).toBeNull()
    enter()
    expect(sent).toHaveBeenCalledExactlyOnceWith("Ask @m", [])
  })
})
