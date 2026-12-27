// What a colleague wrote and did, as steps, rows of a terminal and notes: the parts without a screen.

import { describe, expect, it } from "vitest"
import { rowsOf } from "./ansi"
import { notesOf } from "./notes"
import { hide, HIDDEN, quoted, shown } from "./plain"
import { shapeOf } from "./shape"
import { clean, firstOf, lastSaid, stepsOf, type Line } from "./steps"
import { doorOf } from "./taken"

// Made up, and put together here so that nothing that looks for keys stops at this file.
const KEY = ["sk", "live", "51MadeUpForThisTest9aQx7ZrT2"].join("_")
const TOKEN = `ghp_${"a1B2c3D4e5".repeat(4).slice(0, 36)}`

const said = (place: number, text: string, more: Partial<Line> = {}): Line => ({ place, kind: "text", text, ...more })
const did = (place: number, tool: string | undefined, text: string, more: Partial<Line> = {}): Line => ({ place, kind: "tool", text, ok: true, ...(tool ? { tool } : {}), ...more })

describe("steps", () => {
  it("begin with a sentence of the colleague, and hold what was done until the next one", () => {
    const steps = stepsOf([said(1, "I read how the basket adds up now. Three pages use it."), did(2, "read", "src/basket/sum.ts"), did(3, "read", "src/basket/lines.ts"), said(4, "The first check fails"), did(5, "run", "bun test", { ok: false })], false)
    expect(steps.map(({ title, more, is, did: { length } }) => [title, more, is, length])).toEqual([
      ["I read how the basket adds up now", "Three pages use it.", "done", 2],
      ["The first check fails", "", "wrong", 1],
    ])
  })

  it("say what was done where nothing was written, and count a file once", () => {
    const steps = stepsOf([did(1, "read", "a.ts"), did(2, "read", "a.ts"), did(3, "read", "b.ts"), did(4, "edit", "a.ts"), did(5, "write", "b.ts"), did(6, "run", "bun test"), did(7, "finish", "done")], false)
    expect(steps.map(({ title, own }) => [title, own])).toEqual([["Read two files", false], ["Changed two files", false], ["Ran a command", false], ["Handed it over", false]])
  })

  it("claim no more than is known about a tool without a name, or one that nobody here knows", () => {
    expect(stepsOf([did(1, undefined, "x"), did(2, undefined, "y")], false)[0]!.title).toBe("Did two things without a word")
    expect(stepsOf([did(1, "toString", "x")], false)[0]!.title).toBe("Used another tool")
  })

  it("only call the last one unfinished, and only while the work runs", () => {
    const lines = [said(1, "One."), said(2, "Two.")]
    expect(stepsOf(lines, true).map(({ is }) => is)).toEqual(["done", "working"])
    expect(stepsOf(lines, false).map(({ is }) => is)).toEqual(["done", "done"])
  })

  it("read marks of a page as plain text, and cut a long sentence at a word", () => {
    expect(firstOf("## **Now** I look at `sum.ts`:\n- one\n- two")).toEqual({ title: "Now I look at sum.ts", more: "one\ntwo" })
    const long = firstOf("word ".repeat(80))
    expect(long.title.length).toBeLessThanOrEqual(151)
    expect(long.title.endsWith("word…")).toBe(true)
    expect(firstOf("Version 1.4 is in use now. Good.").title).toBe("Version 1.4 is in use now")
  })

  it("give the last words, from the beginning of a sentence", () => {
    expect(lastSaid([said(1, "First."), did(2, "run", "x")])).toBe("First.")
    expect(lastSaid([said(1, `${"a ".repeat(100)}end. This is the last sentence, and it is long enough to be read alone.`)], 100)).toBe("This is the last sentence, and it is long enough to be read alone.")
    expect(lastSaid([])).toBe("")
  })

  it("never hold a key", () => {
    const line = said(1, `The key is ${KEY}. I go on.`)
    expect(clean(line)).toBe(`The key is ${HIDDEN}. I go on.`)
    expect(JSON.stringify(stepsOf([line], true).map(({ title, more }) => [title, more]))).not.toContain(KEY)
  })
})

describe("text of somebody else", () => {
  it("shows no key in any of the forms in which one is printed", () => {
    for (const text of [`STRIPE_SECRET_KEY=${KEY}`, `export API_KEY=abcdefgh12345678`, `Authorization: Bearer abc123def456ghi789jkl`, `token ${TOKEN}`, `-----BEGIN RSA PRIVATE KEY-----\nMIIE1234\n5678\n-----END RSA PRIVATE KEY-----`, `-----BEGIN PRIVATE KEY-----\nMIIE1234 cut off`]) {
      expect(hide(text), text).toContain(HIDDEN)
      for (const part of [KEY, TOKEN, "abcdefgh12345678", "abc123def456ghi789jkl", "MIIE1234"]) expect(hide(text), text).not.toContain(part)
    }
  })

  it("shows nothing of a private key whose first lines are out of sight", () => {
    const end = "MIIE1234abcd\n5678efgh==\n-----END PRIVATE KEY-----\n$ next"
    expect(hide(end)).toBe(`${HIDDEN}\n$ next`)
    expect(hide(`$ cat key.pem | tail\n${end}`)).toBe(`$ cat key.pem | tail\n${HIDDEN}\n$ next`)
    expect(hide(`-----BEGIN PRIVATE KEY-----\n${end}`)).toBe(`${HIDDEN}\n$ next`)
  })

  it("leaves what is no key as it is", () => {
    for (const text of ["SHOP=garden", "API_KEY=$API_KEY", "const token = process.env.TOKEN", "The key of the plant is its name.", "bearer of good news"]) expect(hide(text), text).toBe(text)
  })

  it("takes out signs that turn a line around", () => {
    expect(shown("sum\u202Egnp.exe\u200B\r\nnext")).toBe("sumgnp.exe\nnext")
  })

  it("puts quotation marks around words that have some", () => {
    expect(quoted("It says “Sold out” now.")).toBe("“It says ‘Sold out’ now.”")
  })
})

describe("the rows of a terminal", () => {
  const text = (value: string) => rowsOf(value).map((row) => row.map((piece) => piece.text).join(""))
  const e = "\u001b"

  it("turn colours into tones, and leave no order of the terminal behind", () => {
    expect(rowsOf(`${e}[32m✓${e}[0m twelve ${e}[2m[1ms]${e}[0m`)).toEqual([[{ text: "✓", tone: "good" }, { text: " twelve ", tone: null }, { text: "[1ms]", tone: "dim" }]])
    expect(text(`${e}]0;a title\u0007one${e}[2J${e}[1;1Htwo${e}]8;;http://x${e}\\link`)).toEqual(["onetwolink"])
    expect(rowsOf(`${e}[38;5;31mplain`)[0]![0]!.tone).toBeNull()
  })

  it("write over a line as a terminal does", () => {
    expect(text("10 %\r100 %\ndone")).toEqual(["100 %", "done"])
    expect(text(`long words\r${e}[Kshort`)).toEqual(["short"])
    expect(text("ab\bc\n\tx")).toEqual(["ac", "        x"])
  })

  it("hide a key also where colours or a new line are in the middle of it", () => {
    const half = Math.floor(KEY.length / 2)
    expect(text(`KEY ${KEY.slice(0, half)}${e}[33m${KEY.slice(half)}${e}[0m end`)).toEqual([`KEY ${HIDDEN} end`])
    const block = text(`-----BEGIN PRIVATE KEY-----\nMIIE1234\n-----END PRIVATE KEY-----\nnext`)
    expect(block.join("\n")).not.toContain("MIIE")
    expect(block[0]).toBe(HIDDEN)
    expect(block.at(-1)).toBe("next")
  })
})

describe("notes", () => {
  const person = { kind: "person", id: "anna", name: "Anna", for: null, through: "app" }
  const message = (id: string, body: string, at: number, more: object = {}) => ({ id, from: person, to: ["coder-1"], body, at, thread: "T6", ...more }) as never
  const base = { mine: [], agent: "coder-1", me: "anna", from: 100, until: null, lines: [said(3, "a", { at: 200 }), said(7, "b", { at: 400 })] }

  it("stand where they were said", () => {
    expect(notesOf({ ...base, messages: [message("m1", "Early", 150), message("m2", "Between", 300), message("m3", "Late", 500)] }).map(({ text, after }) => [text, after])).toEqual([["Early", -1], ["Between", 3], ["Late", 7]])
  })

  it("have no place where the story says no times, also when only its end has some", () => {
    expect(notesOf({ ...base, lines: [said(1, "a")], messages: [message("m1", "Words", 150)] })[0]!.after).toBeNull()
    expect(notesOf({ ...base, lines: [said(1, "a"), said(2, "b", { at: 400 })], messages: [message("m1", "Words", 150)] })[0]!.after).toBeNull()
  })

  it("leave out what belongs to others, to another agent, or to another try", () => {
    const from = { ...person, kind: "agent" }
    expect(notesOf({ ...base, until: 600, messages: [message("m1", "Of an agent", 150, { from }), message("m2", "To another", 150, { to: ["coder-2"] }), message("m3", "Before", 50), message("m4", "After", 700)] })).toEqual([])
  })

  it("show what was just sent once, when the record has it too", () => {
    const mine = [{ key: "mine-1", of: "here/shop/27", who: "You", mine: true, text: "Hello", at: 410, after: 7 }]
    expect(notesOf({ ...base, mine, messages: [] })).toHaveLength(1)
    expect(notesOf({ ...base, mine, messages: [message("m1", "Hello", 415)] })).toMatchObject([{ key: "mine-1", who: "You", after: 7 }])
  })
})

it("goes only through a door that is a page", () => {
  expect(doorOf({ url: "http://127.0.0.1:6080/desk", ends: 0 })).toBe("http://127.0.0.1:6080/desk")
  for (const url of ["javascript:alert(1)", "file:///etc/passwd", "http://a:b@host/", "", "desk"]) expect(doorOf({ url, ends: 0 }), url).toBeNull()
})

it("fits the room there is", () => {
  expect(shapeOf(60, 48)).toBe("wide")
  expect(shapeOf(24, 48)).toBe("tall")
  expect(shapeOf(40, 28)).toBe("small")
  expect(shapeOf(90, 28)).toBe("wide")
})
