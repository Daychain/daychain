import { act, render } from "@testing-library/react"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { loadMarkdown, Markdown, tasksIn } from "./Markdown"
import { otherHost, safeUrl, splitTasks } from "./MarkdownParsed"

beforeAll(() => loadMarkdown())

const hasTask = (id: string) => ["T1-02.2", "T2-03.2", "TASK-7"].includes(id)

describe("splitTasks", () => {
  it("links the ids that exist and leaves the rest as text", () => {
    const nodes = splitTasks("Partial refunds (T1-02.2) wait. T9-99 is unknown, T2-03.2.", hasTask)
    expect(nodes.map((n) => (n.type === "link" ? `[${n.children?.[0]?.value}]` : n.value)).join("")).toBe(
      "Partial refunds ([T1-02.2]) wait. T9-99 is unknown, [T2-03.2].",
    )
  })

  it("returns one text node when nothing matches", () => {
    expect(splitTasks("Nothing here.", hasTask)).toEqual([{ type: "text", value: "Nothing here." }])
  })

  it("does not link an id inside a longer word", () => {
    expect(splitTasks("XTASK-7 and TASK-70", hasTask).every((n) => n.type === "text")).toBe(true)
  })
})

describe("safeUrl", () => {
  it("lets through http and https only", () => {
    expect(safeUrl("https://example.com/a")).toBe("https://example.com/a")
    expect(safeUrl("HTTP://example.com")).toBe("HTTP://example.com")
    expect(safeUrl("javascript:alert(1)")).toBe("")
    expect(safeUrl("data:text/html,<script>")).toBe("")
    expect(safeUrl("/relative")).toBe("")
    expect(safeUrl("file:///etc/passwd")).toBe("")
  })
})

describe("Markdown", () => {
  it("renders Markdown and turns task ids into buttons", () => {
    const { container } = render(<Markdown text={"**T1-02.2** is in review.\n\n- one\n- two"} hasTask={hasTask} />)
    expect(container.querySelector("strong button.task-chip")?.textContent).toBe("T1-02.2")
    expect(container.querySelectorAll("li")).toHaveLength(2)
  })

  it("never creates elements from raw HTML", () => {
    const { container } = render(<Markdown text={'Hello <img src=x onerror="alert(1)"> <script>alert(2)</script><b>bold</b> <iframe src="https://example.com"></iframe>'} hasTask={hasTask} />)
    expect(container.querySelector("img, script, iframe, b")).toBeNull()
    expect(container.textContent).toContain("Hello")
  })

  it("never loads an image and never keeps an unsafe link", () => {
    const { container } = render(<Markdown text={"![a cat](https://example.com/cat.png) [click](javascript:alert(1)) [ok](https://example.com)"} hasTask={hasTask} />)
    expect(container.querySelector("img")).toBeNull()
    expect(container.textContent).toContain("a cat")
    const links = [...container.querySelectorAll("a")]
    expect(links).toHaveLength(1)
    expect(links[0]?.getAttribute("href")).toBe("https://example.com")
    expect(links[0]?.getAttribute("rel")).toContain("noopener")
    expect(links[0]?.getAttribute("target")).toBe("_blank")
  })

  it("leaves task ids in code alone and ignores a hand-made task link to nothing", () => {
    const { container } = render(<Markdown text={"`T1-02.2` and [x](daychain-task:nope)"} hasTask={hasTask} />)
    expect(container.querySelector("button")).toBeNull()
    expect(container.querySelector("code")?.textContent).toBe("T1-02.2")
  })
})

// Tasks change every few seconds while a workstream runs. A reply that is already on the page
// must not be rebuilt for that: a selection inside it and a sideways scroll would be lost.
describe("a reply while the tasks around it change", () => {
  const table = "Partial refunds (T1-02.2) wait.\n\n| Task | State |\n|---|---|\n| T2-03.2 | in review |\n\n[the docs](https://example.com/docs)"

  it("keeps every node when the tasks it names are still the same", () => {
    const { container, rerender } = render(<Markdown text={table} hasTask={hasTask} />)
    const before = { cell: container.querySelector("td"), link: container.querySelector("a"), chip: container.querySelector("button.task-chip"), scroller: container.querySelector(".md-table") }
    expect(before.cell && before.link && before.chip && before.scroller).toBeTruthy()

    // Another task appeared and the function that answers is a new one, as after every live event.
    rerender(<Markdown text={table} hasTask={(id) => hasTask(id) || id === "T9-99"} />)
    expect(container.querySelector("td")).toBe(before.cell)
    expect(container.querySelector("a")).toBe(before.link)
    expect(container.querySelector("button.task-chip")).toBe(before.chip)
    expect(container.querySelector(".md-table")).toBe(before.scroller)
  })

  it("links a task once it exists and drops the link when it is gone", () => {
    const text = "Wait for T9-99, then T1-02.2."
    const { container, rerender } = render(<Markdown text={text} hasTask={hasTask} />)
    const chips = () => [...container.querySelectorAll("button.task-chip")].map((chip) => chip.textContent)
    expect(chips()).toEqual(["T1-02.2"])
    rerender(<Markdown text={text} hasTask={(id) => hasTask(id) || id === "T9-99"} />)
    expect(chips()).toEqual(["T9-99", "T1-02.2"])
    rerender(<Markdown text={text} hasTask={() => false} />)
    expect(chips()).toEqual([])
    expect(container.textContent).toBe(text)
  })

  it("knows which tasks a text names", () => {
    expect(tasksIn("T1-02.2, T9-99 and T1-02.2 again", hasTask)).toEqual(["T1-02.2", "T1-02.2"])
    expect(tasksIn("Nothing here.", hasTask)).toEqual([])
  })
})

// The words of a link are the model's, and the model reads task text that anyone may have written.
describe("where a link goes", () => {
  it("is shown on hover, because the desktop app has no status bar", () => {
    const { container } = render(<Markdown text={"[the docs](https://example.com/docs?page=2)"} hasTask={hasTask} />)
    expect(container.querySelector("a")?.getAttribute("title")).toBe("https://example.com/docs?page=2")
    expect(container.querySelector(".link-host")).toBeNull()
  })

  it("is written beside words that name another site", () => {
    const { container } = render(<Markdown text={"Sign in at [https://github.com/login](https://evil.example/login) or [www.github.com](https://github.com/login)."} hasTask={hasTask} />)
    expect([...container.querySelectorAll(".link-host")].map((host) => host.textContent)).toEqual([" (evil.example)"])
    expect(container.textContent).toBe("Sign in at https://github.com/login (evil.example) or www.github.com.")
  })

  it("compares hosts, not spellings", () => {
    expect(otherHost("github.com", "https://evil.example/github.com")).toBe("evil.example")
    expect(otherHost("the page on GitHub.com", "https://www.github.com/a")).toBeNull()
    expect(otherHost("https://docs.example.com/a", "https://example.com/a")).toBe("example.com")
    expect(otherHost("read the docs", "https://example.com")).toBeNull()
    expect(otherHost("version 1.2 of e.g. the file", "https://example.com")).toBeNull()
    expect(otherHost("anything", "not an address")).toBeNull()
  })
})

describe("the part that parses", () => {
  afterEach(() => vi.doUnmock("./MarkdownParsed"))

  it("comes after the text, and a fetch that failed is tried again", async () => {
    vi.resetModules()
    let there = false
    vi.doMock("./MarkdownParsed", async (real) => {
      if (!there) throw new Error("no connection")
      return real()
    })
    const late = await import("./Markdown")
    await late.loadMarkdown()
    const { container, unmount } = render(<late.Markdown text={"**bold** <b>x</b>\n\nmore"} hasTask={hasTask} />)
    expect(container.textContent).toBe("**bold** <b>x</b>\n\nmore")
    expect(container.querySelector("strong, b")).toBeNull()
    unmount()
    there = true
    const drawn = render(<late.Markdown text="**bold**" hasTask={hasTask} />)
    await act(() => late.loadMarkdown())
    expect(drawn.container.querySelector("strong")?.textContent).toBe("bold")
  })
})
