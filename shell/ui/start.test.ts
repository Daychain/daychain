// The first window has a style of its own, because nothing of the app is there while the service starts. It has to look like the app all the same.

import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const style = readFileSync(join(import.meta.dir, "start.css"), "utf8")
const tokens = readFileSync(join(import.meta.dir, "../../app/src/styles/tokens.css"), "utf8")
/** The two values of a colour of the app, for the light and for the dark. The first place where it stands is the usual look. */
const inApp = (name: string): string[] => new RegExp(`--${name}: light-dark\\((#\\w+), (#\\w+)\\)`).exec(tokens)!.slice(1)

test("what is pressed first looks as it does in the app, in the light and in the dark", () => {
  const [dark, light] = style.split("prefers-color-scheme: light") as [string, string]
  for (const name of ["solid", "solid-hover", "on-solid"]) {
    const [inLight, inDark] = inApp(name)
    expect(dark).toContain(`--${name}: ${inDark};`)
    expect(light).toContain(`--${name}: ${inLight};`)
  }
  expect(/button\.main \{[^}]*\}/.exec(style)![0]).toContain("background: var(--solid)")
})

/** As much of a page as the script uses. */
class Part {
  classes = new Set<string>()
  classList = { toggle: (name: string, on: boolean): void => void (on ? this.classes.add(name) : this.classes.delete(name)) }
  children: Part[] = []
  hidden = false
  textContent = ""
  get firstChild(): Part | undefined {
    return this.children[0]
  }
  replaceChildren(...all: Part[]): void {
    this.children = all
  }
  addEventListener(): void {}
  focus(): void {}
}

test("one step alone has no number, and several are counted", () => {
  const script = readFileSync(join(import.meta.dir, "start.js"), "utf8")
  /** The list of steps when the shell gives these words. */
  const steps = (todo: string[]): Part => {
    const parts = new Map<string, Part>()
    const at = (id: string): Part => parts.get(id) ?? (parts.set(id, new Part()), parts.get(id)!)
    const page = { getElementById: at, createElement: () => new Part(), body: new Part() }
    new Function("document", "location", "addEventListener", script)(page, { hash: `#word=${encodeURIComponent(JSON.stringify({ title: "Something is in the way", todo }))}` }, () => {})
    return at("todo")
  }
  const [one, two] = [steps(["Quit the other program."]), steps(["Do this.", "And then that."])]
  expect([one.children.map((step) => step.textContent), one.classes.has("one")]).toEqual([["Quit the other program."], true])
  expect([two.children.length, two.classes.has("one")]).toEqual([2, false])
  expect(style).toMatch(/ol\.one \{[^}]*list-style: none/)
})
