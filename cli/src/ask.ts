// The two kinds of question: choose from a list, and type a line. In a normal
// terminal they are drawn in place, with the answers so far above them. In plain
// mode they are ordinary lines, so a screen reader can follow.

import * as readline from "node:readline"
import { bold, dim, green, type Terminal, yellow } from "./terminal"

export const back = Symbol("back")
export type Choice<T> = { label: string; /** A few quiet words next to it. */ hint?: string; value: T }
type Asked = { title: string; about?: string }
export type Pick<T> = Asked & { choices: Choice<T>[]; selected?: number }
type Line = Asked & { value?: string; /** What is wrong with an answer, or null. */ check?(text: string): string | null }

/** The person pressed Ctrl+C, or Esc at the first question. */
export class Stopped extends Error {}

export interface Questions {
  /** Answers that stay in view above the question. */
  answered: { title: string; answer: string }[]
  pick<T>(question: Pick<T>): Promise<T | typeof back>
  line(question: Line): Promise<string | typeof back>
  /** Leaves the answers so far on the screen and begins without any. */
  keep(): void
  /** Writes something above the next question that stays there. */
  print(write: () => void): void
  /** Takes the question off the screen and gives the terminal back. */
  close(): void
}

export const createQuestions = (terminal: Terminal): Questions => (terminal.look.plain ? plainQuestions(terminal) : drawnQuestions(terminal))

type Key = { name?: string; ctrl?: boolean; meta?: boolean; sequence: string }

function drawnQuestions(terminal: Terminal): Questions {
  const { stdin, stdout } = terminal, keys: Key[] = []
  let wake: (() => void) | null = null, redraw: (() => void) | null = null
  /** What is on the screen now, and where in it the cursor is. */
  let drawn: { lines: string[]; row: number; column: number } = { lines: [], row: 0, column: 0 }

  const hear = (_text: string | undefined, key: Key): void => { keys.push(key); wake?.() }
  const resized = (): void => redraw?.()
  const restore = (): void => {
    if (stdin.destroyed) return
    stdin.setRawMode(false)
    stdout.write("\x1b[?2004l\x1b[?25h")
  }
  const leave = (): never => process.exit(143)
  readline.emitKeypressEvents(stdin, { escapeCodeTimeout: 50 } as unknown as readline.Interface)
  stdin.setRawMode(true)
  stdout.write("\x1b[?2004h")
  // The window was closed. There is nobody left to ask, and no signal has to come with it.
  stdin.on("keypress", hear).once("end", leave).resume()
  stdout.on("resize", resized)
  process.on("exit", restore).on("SIGTERM", leave).on("SIGHUP", leave)

  async function next(): Promise<Key> {
    while (!keys.length) await new Promise<void>(resolve => (wake = resolve))
    const key = keys.shift()!
    if (key.ctrl && key.name === "c") throw new Stopped()
    return key
  }

  /** Replaces what is drawn. The cursor is hidden when no place for it is given. */
  function draw(lines: string[], cursor: { row: number; column: number } | null): void {
    // A window that became narrower has broken the old lines into more rows.
    const columns = stdout.columns || 80, rows = (text: string): number => Math.max(1, Math.ceil(Bun.stringWidth(text) / columns))
    const up = drawn.lines.slice(0, drawn.row).reduce((sum, line) => sum + rows(line), 0) + Math.floor(drawn.column / columns)
    const at = cursor ?? { row: lines.length - 1, column: Bun.stringWidth(lines.at(-1) ?? "") }
    const move = lines.length - 1 - at.row
    stdout.write(`\x1b[?25l${up ? `\x1b[${up}A` : ""}\r\x1b[J${lines.map(terminal.shade).join("\n")}${cursor ? `${move ? `\x1b[${move}A` : ""}\r${at.column ? `\x1b[${at.column}C` : ""}\x1b[?25h` : ""}`)
    drawn = { lines, ...at }
  }

  const answers = (): string[] => questions.answered.flatMap(({ title, answer }) => terminal.fold(`${dim(title)}  ${answer}`, 2))
  /** Leaves out the least important parts until everything fits the window. */
  function fit(parts: { answers: string[]; title: string[]; about: string[]; help: string[] }, body: (rows: number) => string[]): { lines: string[]; top: number } {
    const rows = Math.max(3, (stdout.rows || 24) - 1), gap = (part: string[]): string[] => (!part.length || part.at(-1) === "" ? part : [...part, ""])
    const wanted = body(Infinity).length
    for (const keep of [parts, { ...parts, answers: [] }, { ...parts, answers: [], about: [] }, { ...parts, answers: [], about: [], help: [] }]) {
      const head = [...gap(keep.answers), ...keep.title, ...gap(keep.about)], foot = keep.help.length ? ["", ...keep.help] : [], room = rows - head.length - foot.length
      // A long list is better read in parts than without the words that explain it.
      if (room >= (keep.answers.length ? wanted : Math.min(wanted, 6)) || keep.help.length === 0) return { lines: [...head, ...body(Math.max(1, room)), ...foot], top: head.length }
    }
    throw new Error("unreachable")
  }
  const parts = (question: Asked, help: string) => ({
    answers: answers(), title: terminal.fold(bold(question.title), 2), about: question.about ? terminal.fold(dim(question.about), 2) : [""], help: terminal.fold(dim(help), 2),
  })

  const questions: Questions = {
    answered: [],
    async pick({ choices, selected = 0, ...question }) {
      let at = selected
      const wide = Math.max(...choices.map(choice => Bun.stringWidth(choice.label))) + 3
      const beside = choices.every(choice => 4 + wide + Bun.stringWidth(choice.hint ?? "") <= terminal.width())
      const entry = ({ label, hint }: Choice<unknown>, index: number): string[] => {
        const [first = "", ...rest] = terminal.fold(label, 4), here = index === at, mark = here ? `  ${green(">")} ` : "    "
        const name = (text: string): string => (here ? bold(text) : text)
        if (beside) return [`${mark}${name(first.slice(4))}${hint ? " ".repeat(wide - Bun.stringWidth(label)) + dim(hint) : ""}`]
        return [mark + name(first.slice(4)), ...rest.map(name), ...(hint ? terminal.fold(dim(hint), 6) : [])]
      }
      const body = (rows: number): string[] => {
        const entries = choices.map(entry), total = entries.flat().length
        if (total <= rows) return entries.flat()
        // Shows the choices around the selected one, and how many there are above and below.
        const room = rows > 4 ? rows - 2 : rows, size = (): number => entries.slice(from, to).flat().length
        let from = at, to = at + 1
        for (let grown = true; grown;) {
          grown = false
          if (to < choices.length && size() + entries[to]!.length <= room) { to++; grown = true }
          if (from > 0 && size() + entries[from - 1]!.length <= room) { from--; grown = true }
        }
        const more = (number: number, where: string): string[] => (number && room < rows ? [`    ${dim(`${number} more ${where}`)}`] : [])
        return [...more(from, "above"), ...entries.slice(from, to).flat().slice(0, room), ...more(choices.length - to, "below")]
      }
      redraw = () => draw(fit(parts(question, "Up and Down to move, Enter to choose, Esc to go back"), body).lines, null)
      for (;;) {
        redraw()
        const { name, ctrl } = await next()
        if (name === "return" || name === "enter") return choices[at]!.value
        if (name === "escape") return back
        if (name === "up" || (ctrl && name === "p")) at = (at + choices.length - 1) % choices.length
        if (name === "down" || (ctrl && name === "n") || name === "tab") at = (at + 1) % choices.length
        if (name === "home") at = 0
        if (name === "end") at = choices.length - 1
      }
    },

    async line({ value = "", check, ...question }) {
      const split = (text: string): string[] => [...new Intl.Segmenter().segment(text)].map(part => part.segment)
      let text = split(value), at = text.length, wrong: string | null = null, pasting = false
      redraw = () => {
        const room = Math.max(4, terminal.width() - 5), rows = [""]
        let cursor = { row: 0, column: 0 }
        for (const [index, character] of [...text, ""].entries()) {
          if (Bun.stringWidth(rows.at(-1)! + character) > room || (index === text.length && at === index && Bun.stringWidth(rows.at(-1)!) >= room)) rows.push("")
          if (index === at) cursor = { row: rows.length - 1, column: Bun.stringWidth(rows.at(-1)!) }
          rows[rows.length - 1] += character
        }
        const typed = rows.map((row, index) => (index ? "    " : `  ${green(">")} `) + row), { lines, top } = fit(parts(question, "Enter to go on, Esc to go back"), () => [...typed, ...(wrong ? terminal.fold(yellow(wrong), 4) : [])])
        draw(lines, { row: top + cursor.row, column: 4 + cursor.column })
      }
      for (;;) {
        redraw()
        const { name, ctrl, meta, sequence } = await next()
        const put = (added: string): void => { const characters = split(added); text.splice(at, 0, ...characters); at += characters.length }
        if (name === "paste-start") pasting = true
        else if (name === "paste-end") pasting = false
        else if (pasting) put(sequence.replace(/\p{Cc}+/gu, " "))
        else if (name === "return" || name === "enter") {
          const answer = text.join("").trim()
          wrong = check?.(answer) ?? null
          if (wrong === null) return answer
        }
        else if (name === "escape") return back
        else if (name === "left" || (ctrl && name === "b")) at = Math.max(0, at - 1)
        else if (name === "right" || (ctrl && name === "f")) at = Math.min(text.length, at + 1)
        else if (name === "home" || (ctrl && name === "a")) at = 0
        else if (name === "end" || (ctrl && name === "e")) at = text.length
        else if (name === "backspace") { if (at) text.splice(--at, 1) }
        else if (name === "delete" || (ctrl && name === "d")) text.splice(at, 1)
        else if (ctrl && name === "u") { text = text.slice(at); at = 0 }
        else if (ctrl && name === "k") text = text.slice(0, at)
        else if (ctrl && name === "w") { const kept = split(text.slice(0, at).join("").replace(/\S*\s*$/, "")); text = [...kept, ...text.slice(at)]; at = kept.length }
        else if (!ctrl && !meta && !/\p{Cc}/u.test(sequence)) put(sequence)
      }
    },

    keep() {
      if (questions.answered.length) questions.print(() => stdout.write(`${answers().join("\n")}\n`))
      questions.answered = []
    },
    print(write) {
      draw([""], null)
      stdout.write("\x1b[?25h")
      write()
      stdout.write("\n")
      drawn = { lines: [], row: 0, column: 0 }
    },

    close() {
      redraw = null
      draw([""], null)
      stdin.off("keypress", hear).off("end", leave).pause()
      stdout.off("resize", resized)
      process.off("exit", restore).off("SIGTERM", leave).off("SIGHUP", leave)
      restore()
    },
  }
  return questions
}

function plainQuestions(terminal: Terminal): Questions {
  const lines: string[] = [], reader = readline.createInterface({ input: terminal.stdin, terminal: false })
  let ended = false, wake: (() => void) | null = null
  reader.on("line", line => { lines.push(line); wake?.() }).on("close", () => { ended = true; wake?.() })
  // Here Ctrl+C arrives as a signal, also while nothing is being asked.
  const interrupted = (): void => { ended = true; lines.length = 0; wake?.() }
  process.on("SIGINT", interrupted)

  async function answer(prompt: string): Promise<string> {
    terminal.stdout.write(`${prompt} `)
    while (!lines.length && !ended) await new Promise<void>(resolve => (wake = resolve))
    if (!lines.length) throw new Stopped()
    return lines.shift()!.trim()
  }
  const open = ({ title, about }: Asked): void => {
    terminal.say()
    terminal.say(title)
    if (about) terminal.say(about)
  }

  return {
    answered: [],
    async pick({ choices, selected = 0, ...question }) {
      open(question)
      choices.forEach(({ label, hint }, index) => terminal.say(`${index + 1}. ${label}${hint ? ` (${hint})` : ""}${index === selected ? ". Recommended" : ""}.`))
      for (;;) {
        const said = await answer(`Type a number, or press Enter for ${selected + 1}. Type "back" to go back:`)
        if (said.toLowerCase() === "back") return back
        const choice = said === "" ? choices[selected] : /^\d+$/.test(said) ? choices[Number(said) - 1] : undefined
        if (choice) return choice.value
        terminal.say(`There is no "${said}" in this list. Type a number from 1 to ${choices.length}.`)
      }
    },
    async line({ value = "", check, ...question }) {
      open(question)
      for (;;) {
        const said = await answer(value ? `Type your answer, or press Enter for "${value}". Type "back" to go back:` : 'Type your answer. Type "back" to go back:')
        if (said.toLowerCase() === "back") return back
        const wrong = check?.(said || value)
        if (!wrong) return said || value
        terminal.say(wrong)
      }
    },
    keep: () => {},
    print: write => write(),
    close() {
      reader.close()
      process.off("SIGINT", interrupted)
    },
  }
}
