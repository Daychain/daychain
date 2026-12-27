// The four things a server command ever asks. Only for a person at a terminal: the callers look at `terminal.interactive` first.

import { createInterface } from "node:readline"
import type { ServerContext } from "../contract"
import { Stop } from "./entry"

type Terminal = ServerContext["terminal"]
const stopped = () => new Stop("Stopped. Nothing was changed.", 1)

function line(terminal: Terminal, question: string): Promise<string> {
  const reader = createInterface({ input: terminal.stdin, output: terminal.stdout })
  return new Promise((done, fail) => {
    reader.on("SIGINT", () => { reader.close(); terminal.stdout.write("\n"); fail(stopped()) }).on("close", () => fail(stopped()))
    reader.question(question, (answer) => { done(answer.trim()); reader.close() })
  })
}

export async function agreed(terminal: Terminal, question: string): Promise<boolean> {
  for (;;) {
    const answer = (await line(terminal, `\n  ${question} [yes/no] `)).toLowerCase()
    if (["y", "yes"].includes(answer)) return true
    if (["n", "no"].includes(answer)) return false
    terminal.say("Type yes or no.")
  }
}

/** For what only a person confirms, by typing it out. */
export const typed = (terminal: Terminal, question: string): Promise<string> => line(terminal, `\n  ${question}: `)

export async function chosen(terminal: Terminal, question: string, names: string[]): Promise<number> {
  terminal.say(`\n${question}`)
  names.forEach((name, i) => terminal.say(`${i + 1}  ${name}`, 4))
  for (;;) {
    const answer = await line(terminal, "\n  Number: "), number = Number(answer)
    if (Number.isInteger(number) && number >= 1 && number <= names.length) return number - 1
    terminal.say(`Type a number from 1 to ${names.length}.`)
  }
}

/** Reads one line without showing it. */
export function hidden({ stdin, stdout }: Terminal, question: string): Promise<string> {
  // First hidden, then asked: whoever pastes the moment the question is there would see it otherwise.
  stdin.setRawMode(true)
  stdout.write(`\n  ${question} `)
  stdin.resume()
  return new Promise((done, fail) => {
    let typed = ""
    const end = (then: () => void) => { stdin.off("data", take); stdin.setRawMode(false); stdin.pause(); stdout.write("\n"); then() }
    const take = (bytes: Buffer) => {
      for (const letter of bytes.toString("utf8")) {
        if (letter === "\r" || letter === "\n") return end(() => done(typed))
        if (letter === "\x03" || letter === "\x04") return end(() => fail(stopped()))
        if (letter === "\x7f" || letter === "\b") typed = [...typed].slice(0, -1).join("")
        else typed += letter
      }
    }
    stdin.on("data", take)
  })
}
