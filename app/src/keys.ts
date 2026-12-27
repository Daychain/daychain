// Which keys do what. Every action has its keys in the list of actions; a person can give it others. Here is how a key
// is written, how one is recognised, and what happens when two actions want the same.
//
// A key is written "Mod+Shift+K". Mod is Command on an Apple keyboard and Control on every other. "#" stands for any
// digit from 1 to 9.

import { ACTIONS, type Action } from "./actions"
import { onElsewhere, readJson, readPref, writePref } from "./prefs"
import { createStore, useStore } from "./store"

export type KeySet = "auto" | "mac" | "other"

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value)

const TEXT = "copies, cuts, pastes, selects or takes back text everywhere"
const MOVES = "moves through the page, or writes and picks in it"
const REFUSED: Record<string, string> = {
  ...Object.fromEntries(["Mod+C", "Mod+X", "Mod+V", "Shift+Mod+V", "Mod+A", "Mod+Z", "Shift+Mod+Z"].map((key) => [key, TEXT])),
  ...Object.fromEntries(["Tab", "Shift+Tab", "Enter", "Shift+Enter", "Escape", "Space", "Shift+Space", "Backspace", "Shift+Backspace", "Delete", "Shift+Delete", "Left", "Right", "Up", "Down", "Home", "End", "PageUp", "PageDown"].flatMap((key) => (key.startsWith("Shift+") || key === "Escape" ? [[key, MOVES]] : [[key, MOVES], [`Shift+${key}`, MOVES]]))),
  "Mod+Q": "ends the app",
}
/** Why a key cannot be given to an action, in the rest of a sentence that begins with it. Null when it can. */
export const refused = (key: string): string | null => REFUSED[orderly(key)] ?? null

/** Each by itself: what cannot be read is left out, and costs none of the others. So does a key that is not for giving away. */
export const readOwn = (value: unknown): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(isObject(value) ? value : {}).flatMap(([id, keys]): [string, string[]][] => {
      if (!Array.isArray(keys) || !keys.every((key) => typeof key === "string" && key !== "")) return []
      const fine = keys.filter((key: string) => !refused(key))
      return fine.length || !keys.length ? [[id, fine]] : []
    }),
  )
const kept = (): { own: Record<string, string[]>; set: KeySet } => {
  const set = readPref("keyset")
  return { own: readOwn(readJson("keys", {}, isObject)), set: set === "mac" || set === "other" ? set : "auto" }
}
/** What the person changed: the keys of an action in place of its own. An empty list means none. */
export const keyStore = createStore(kept())
/** Another window changed them. */
onElsewhere((name) => {
  if (name !== null && name !== "keys" && name !== "keyset") return
  const next = kept()
  if (JSON.stringify(next) !== JSON.stringify(keyStore.get())) keyStore.set(next)
})
keyStore.subscribe(() => {
  const { own, set } = keyStore.get()
  writePref("keys", Object.keys(own).length ? JSON.stringify(own) : null)
  writePref("keyset", set === "auto" ? null : set)
})

/** Apple's keyboards have Command for shortcuts. There Control belongs to text editing: Control+K deletes to the end of the line. */
export function onApple(): boolean {
  const { set } = keyStore.get()
  return set === "auto" ? /Mac|iPhone|iPad/.test(navigator.platform) : set === "mac"
}

// ── The keys of an action ────────────────────────────────────────────────────

export const firstKeys = (action: Action, apple = onApple()): string[] => (!action.keys ? [] : Array.isArray(action.keys) ? action.keys : action.keys[apple ? "mac" : "other"])
export const keysOf = (action: Action, apple = onApple()): string[] => keyStore.get().own[action.id] ?? firstKeys(action, apple)
export const isChanged = (action: Action): boolean => action.id in keyStore.get().own

export function setKeys(id: string, keys: string[]): void {
  const action = ACTIONS.find((each) => each.id === id)
  if (!action || keys.some(refused)) return
  keyStore.set((state) => {
    const { [id]: _old, ...own } = state.own
    const first = firstKeys(action)
    const same = keys.length === first.length && keys.every((key, i) => key === first[i])
    return { ...state, own: same ? own : { ...own, [id]: keys } }
  })
}

export const resetKeys = (id?: string) =>
  keyStore.set((state) => {
    if (!id) return { ...state, own: {} }
    const { [id]: _old, ...own } = state.own
    return { ...state, own }
  })
/** All of them at once, from a file. */
export const bringKeys = (own: Record<string, string[]>, set: KeySet) => keyStore.set({ own, set })
export const setKeySet = (set: KeySet) => keyStore.set((state) => ({ ...state, set }))

/** Whether two keys can mean the same press. */
const meet = (a: string, b: string) => a === b || (a.endsWith("#") && b.slice(0, -1) === a.slice(0, -1) && /[1-9]$/.test(b)) || (b.endsWith("#") && a.slice(0, -1) === b.slice(0, -1) && /[1-9]$/.test(a))

/** The other actions that have this key. */
export const clashes = (id: string, key: string): Action[] => ACTIONS.filter((each) => each.id !== id && keysOf(each).some((other) => meet(key, other)))

export function useKeys(): { own: Record<string, string[]>; set: KeySet } {
  return useStore(keyStore, (state) => state)
}

/** The first key of an action as it is printed on buttons and in menus. */
export function hint(id: string): string | undefined {
  const action = ACTIONS.find((each) => each.id === id)
  const key = action && keysOf(action)[0]
  return key ? printed(key) : undefined
}

// ── Writing them ─────────────────────────────────────────────────────────────

const MAC: Record<string, string> = { Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Mod: "⌘", Enter: "↩", Backspace: "⌫", Delete: "⌦", Left: "←", Right: "→", Up: "↑", Down: "↓", "#": "1–9", Space: "Space" }
const OTHER: Record<string, string> = { Mod: "Ctrl", Left: "←", Right: "→", Up: "↑", Down: "↓", "#": "1–9", Backspace: "Backspace" }

export function printed(key: string, apple = onApple()): string {
  const parts = split(key)
  if (apple) return parts.map((part) => MAC[part] ?? part).join("")
  return parts.map((part) => OTHER[part] ?? part).join("+")
}

const SAID: Record<string, string> = { Mod: "Command", Alt: "Option", Ctrl: "Control", "#": "a digit", "[": "left bracket", "]": "right bracket", ",": "comma", ".": "period", "/": "slash", "?": "question mark" }
/** The same in words, for a screen reader: signs are read as anything or not at all. */
export const spoken = (key: string, apple = onApple()): string =>
  split(key)
    .map((part) => (part === "Mod" && !apple ? "Control" : part === "Alt" && !apple ? "Alt" : (SAID[part] ?? part)))
    .join(" ")

function split(key: string): string[] {
  return key.endsWith("++") ? [...key.slice(0, -2).split("+").filter(Boolean), "+"] : key === "+" ? ["+"] : key.split("+")
}

// ── Recognising a press ──────────────────────────────────────────────────────

type Press = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">

const NAMED: Record<string, string> = { ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down", " ": "Space", Enter: "Enter", Backspace: "Backspace", Delete: "Delete", Tab: "Tab", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown" }
const CODES: Record<string, string> = { BracketLeft: "[", BracketRight: "]", Comma: ",", Period: ".", Slash: "/", Backslash: "\\", Minus: "-", Equal: "=", Semicolon: ";", Quote: "'", Backquote: "`" }

/** The main key of a press. The letter that is printed on it, unless Option made another sign of it or the keyboard is not a Latin one. */
function mainKey(event: Press): string | null {
  if (NAMED[event.key]) return NAMED[event.key]!
  if (/^F\d{1,2}$/.test(event.key)) return event.key
  const place = /^Key([A-Z])$/.exec(event.code)?.[1] ?? /^Digit(\d)$/.exec(event.code)?.[1] ?? CODES[event.code] ?? null
  if (/^[a-z]$/i.test(event.key) && !event.altKey) return event.key.toUpperCase()
  // With Shift a digit row gives signs, and which ones differs by country: the place of the key says more.
  if (/^[0-9]$/.test(event.key)) return event.key
  if (event.shiftKey || event.altKey) return place ?? (event.key.length === 1 ? event.key : null)
  return event.key.length === 1 && event.key.charCodeAt(0) < 128 ? event.key : place
}

/** How a press is written. Null for a modifier alone. */
export function keyOf(event: Press, apple = onApple()): string | null {
  // A question mark is a sign and not a place: where it stands on the keyboard differs by country.
  if (event.key === "?" && !event.metaKey && !event.ctrlKey && !event.altKey) return "?"
  const main = mainKey(event)
  if (!main) return null
  const parts: string[] = []
  if (apple ? event.ctrlKey : event.metaKey) parts.push(apple ? "Ctrl" : "Meta")
  if (event.altKey) parts.push("Alt")
  if (event.shiftKey) parts.push("Shift")
  if (apple ? event.metaKey : event.ctrlKey) parts.push("Mod")
  return [...parts, main].join("+")
}

/** Puts the parts in the one order they are written in, so "Shift+Mod+D" and "Mod+Shift+D" are the same. */
export function orderly(key: string): string {
  const parts = split(key)
  const main = parts.pop()!
  return [...["Meta", "Ctrl", "Alt", "Shift", "Mod"].filter((each) => parts.includes(each)), main].join("+")
}

/** The action of a press, and the digit when it has one. */
export function actionFor(event: Press): { action: Action; digit: number } | null {
  const key = keyOf(event)
  if (!key) return null
  const digit = /[1-9]$/.test(key) ? Number(key.slice(-1)) : 0
  const any = digit ? `${key.slice(0, -1)}#` : null
  let wide: Action | null = null
  for (const action of ACTIONS) {
    for (const each of keysOf(action)) {
      const own = orderly(each)
      if (own === key) return { action, digit: 0 }
      if (any && own === any) wide ??= action
    }
  }
  return wide ? { action: wide, digit } : null
}
