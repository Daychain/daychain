// How the app looks on this device: colours, text size, how close things stand, motion. One list says what can be
// chosen and in which words, and the settings, the box for everything and the page itself all read it.

import { onElsewhere, readPref, writePref } from "./prefs"
import { createStore } from "./store"

export type Look = {
  theme: "system" | "dark" | "light" | "contrast"
  text: "small" | "normal" | "large" | "larger" | "largest" | "double"
  density: "close" | "normal" | "roomy"
  motion: "system" | "less"
  /** The key of an action on its button. In menus the keys always stand. */
  hints: "off" | "on"
}

type Choice<K extends keyof Look> = { id: Look[K]; label: string }
type Part = { [K in keyof Look]: { part: K; title: string; does: string; words: string; first: Look[K]; choices: Choice<K>[] } }[keyof Look]

export const LOOK: Part[] = [
  {
    part: "theme",
    title: "Colours",
    does: "Dark, light, or as strong as it gets. As the system follows your computer, also when it asks for more contrast.",
    words: "theme dark mode light strong high contrast appearance",
    first: "system",
    choices: [
      { id: "system", label: "As the system" },
      { id: "dark", label: "Dark" },
      { id: "light", label: "Light" },
      { id: "contrast", label: "Strong" },
    ],
  },
  {
    part: "text",
    title: "Text size",
    does: "Everything grows with the text: rows, buttons and the space between them.",
    words: "font zoom bigger smaller letters",
    first: "normal",
    choices: [
      { id: "small", label: "Small" },
      { id: "normal", label: "Normal" },
      { id: "large", label: "Large" },
      { id: "larger", label: "Larger" },
      { id: "largest", label: "Largest" },
      { id: "double", label: "Double" },
    ],
  },
  {
    part: "density",
    title: "Space between rows",
    does: "Close shows more rows at once. Roomy is easier to hit.",
    words: "density compact comfortable dense rows",
    first: "normal",
    choices: [
      { id: "close", label: "Close" },
      { id: "normal", label: "Normal" },
      { id: "roomy", label: "Roomy" },
    ],
  },
  {
    part: "motion",
    title: "Motion",
    does: "Less motion lets everything stand still that does not have to move.",
    words: "animation reduced still",
    first: "system",
    choices: [
      { id: "system", label: "As the system" },
      { id: "less", label: "Less motion" },
    ],
  },
  {
    part: "hints",
    title: "Keys beside things",
    does: "For who likes to work with the keyboard. In menus the keys always stand.",
    words: "shortcuts hints keyboard buttons",
    first: "off",
    choices: [
      { id: "off", label: "Hidden" },
      { id: "on", label: "Shown" },
    ],
  },
]

/** How much larger than normal each text size is. */
const SCALE: Record<Look["text"], number> = { small: 0.9, normal: 1, large: 1.125, larger: 1.25, largest: 1.5, double: 2 }
/** What the browser itself was set to, before this app adds its own: 1 for the usual 16 pixels. */
const BASE = (typeof document === "undefined" ? 0 : parseFloat(getComputedStyle(document.documentElement).fontSize)) / 16 || 1
/** How large the text is, compared to the usual size. Whatever counts room in text has to ask this and not the pixels. */
export const scaleOf = (text: Look["text"]): number => SCALE[text] * BASE

const read = <K extends keyof Look>(part: K): Look[K] => {
  const entry = LOOK.find((each) => each.part === part)!
  const kept = readPref(part)
  return (entry.choices.some((choice) => choice.id === kept) ? kept : entry.first) as Look[K]
}

const kept = (): Look => ({ theme: read("theme"), text: read("text"), density: read("density"), motion: read("motion"), hints: read("hints") })
export const lookStore = createStore<Look>(kept())

const asks = (query: string) => typeof matchMedia === "function" && matchMedia(query).matches

/** Whether things should stand still. */
export const calm = (): boolean => lookStore.get().motion === "less" || asks("(prefers-reduced-motion: reduce)")
export const isDark = (): boolean => {
  const { theme } = lookStore.get()
  return theme === "dark" || (theme !== "light" && !asks("(prefers-color-scheme: light)"))
}

/** Puts the choices on the page, where the style files read them. */
export function applyLook(): void {
  const { theme, text, density, motion, hints } = lookStore.get()
  const root = document.documentElement
  const set = (name: string, value: string | null) => (value === null ? delete root.dataset[name] : (root.dataset[name] = value))
  set("theme", theme === "dark" || theme === "light" ? theme : null)
  set("contrast", theme === "contrast" || (theme === "system" && asks("(prefers-contrast: more)")) ? "more" : null)
  set("density", density === "normal" ? null : density)
  set("motion", motion === "less" ? "less" : null)
  set("hints", hints === "on" ? "shown" : null)
  root.style.fontSize = text === "normal" ? "" : `${SCALE[text] * 100}%`
}

export function setLook<K extends keyof Look>(part: K, value: Look[K]): void {
  writePref(part, value === LOOK.find((each) => each.part === part)!.first ? null : value)
  lookStore.set((look) => (look[part] === value ? look : { ...look, [part]: value }))
  applyLook()
}

/** One text size up or down. It stays where it is at either end. */
export function stepText(by: -1 | 1): void {
  const sizes = LOOK.find((each) => each.part === "text")!.choices.map((choice) => choice.id as Look["text"])
  const next = sizes[sizes.indexOf(lookStore.get().text) + by]
  if (next) setLook("text", next)
}

export const toggleTheme = () => setLook("theme", isDark() ? "light" : "dark")

/** Another window changed the look: this one follows. */
onElsewhere((name) => {
  if (name !== null && !LOOK.some((each) => each.part === name)) return
  const next = kept()
  const now = lookStore.get()
  if (LOOK.every(({ part }) => next[part] === now[part])) return
  lookStore.set(next)
  applyLook()
})
