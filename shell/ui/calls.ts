// What a page can ask of the desktop app, and what the app tells a page. The app refuses every call that is not in this list or
// has another form, and every page that does not come from the service on this computer.
//
// It needs no package. `inApp()` is false in a browser: every feature needs a way without the app.
//
// No call decides anything. "Pause" in the menu bar comes to the page as an event, and the page asks the factory for it.

import type { AddReply, AddStep } from "../connect/contract/client-contract"

// ── Forms ────────────────────────────────────────────────────────────────────

/** Letters, digits and . _ : @ ~ + -, at most 200. */
export type Id = string

/** One thing in one factory. Ids are those of the service. `in` names the workstream or project where an id is only unique in there. */
export type Item =
  | { kind: "home" }
  | { kind: "factory"; factory: Id }
  | { kind: "goal" | "task" | "change" | "question" | "agent" | "message"; factory: Id; id: Id; in?: Id | null }

export type Factory = {
  /** The page's own id of it, the same in every call. */
  id: Id
  /** The person's own name for it: one line, at most 40 characters. It is the title of messages. */
  name: string
  state: "running" | "paused" | "stuck" | "away"
  /** What waits on this person. The sum over all factories is the number on the icon. */
  waiting: number
  /** Agents at work. */
  working: number
  /** It runs on this computer. Then quitting the app may stop it, and a secret can be given to it. */
  here: boolean
  /** The button this person may press now. Null: none, for example for a viewer or while it is not reached. */
  may: "pause" | "continue" | null
}

/** The only reasons to call a person. "answered" is the one that they asked for: a colleague answered them after they had left. */
export type Why = "needs_you" | "finished" | "stuck" | "answered"

export type Rules = {
  /** Times of this computer, "22:00". Nothing is shown in between; at the end comes one message about all of it. */
  quiet: { from: string; to: string } | null
  /** What is switched off: a kind everywhere, a factory, or one kind of one factory. */
  off: { factory: Id | null; kind: Why | null }[]
  /** False at first. */
  sound: boolean
}

export type MenuItem = {
  /** Comes back in the event `menu`. */
  id: Id
  title: string
  /** "mod+shift+k". `mod` is Command. One of mod, ctrl or alt has to be in it, but with F1 to F12. */
  key?: string
  /** Shown, and cannot be chosen now. */
  off?: boolean
  /** With or without a tick. Left out: it has none. */
  ticked?: boolean
}

export type Menu = {
  /** One of the usual ones, or a name of your own such as "Go". Those stand between View and Window. */
  name: "app" | "file" | "edit" | "view" | "window" | "help" | (string & {})
  items: (MenuItem | { line: true } | { title: string; items: MenuItem[] })[]
}

export type Choices = {
  /** Starts when the person signs in to the Mac, without a window. "to_allow": macOS wants to hear it in its own settings. */
  login: "on" | "off" | "to_allow" | "none"
  menu_bar: boolean
  /** Shows and hides the app from every program. Null: none, as at first. */
  key: string | null
}

export type Info = {
  version: string
  /** "macOS 15.2" */
  system: string
  processor: "arm64" | "x64"
  /** `main`: the window that is always there. Only its page hands over status and notices. */
  window: { main: boolean; zoom: number; /** It has a screen of its own, so its three buttons do not lie over the page. */ full: boolean }
  choices: Choices
  notices: Rules
  /** Whether there is an address for new versions. Without one, show no button for it. */
  updates: boolean
  /** What this version of the app can. An older app under a newer page lacks some: ask with `can()`. */
  calls: (keyof Calls)[]
}

export type AskSecret = {
  do: "add" | "replace"
  /** A factory of the last `status_show` with `here: true`. */
  factory: Id
  /** A to Z, digits and "_", at most 100. */
  name: string
  /** `client` is name and secret of an app of one's own: two fields. A `sign_in` is not typed but done in the browser. */
  kind: "key" | "password" | "client"
  /** What for, in one line of at most 200. It is shown in quotation marks. */
  about: string
  /** The only addresses it can go to, like models.example.com. Only a password can have none. */
  hosts: string[]
  /** `service`: into the vault of the factory. `keychain`: into the Keychain of this Mac, where the vault reads it. */
  to: "service" | "keychain"
}

/** The form of each call and its answer. When a call fails, it throws an Error with a sentence that can be shown. */
export type Calls = {
  desktop_info: { form: {}; answer: Info }
  /** Use `watch()` below. */
  desktop_watch: { form: { to: string }; answer: null }
  /**
   * Asks the service on this computer for its proof, as the app did before it opened this page. False: nothing answers there, or
   * another program does. Ask after each lost connection, and send nothing with the sign-in in it until the answer is true.
   */
  service_prove: { form: {}; answer: boolean }
  /** Main window. All factories, each time something in them changes. Until the first one there is no number and no name. */
  status_show: { form: { factories: Factory[] }; answer: null }
  /**
   * Main window. Hand over all news of these kinds, also while the app is in front: the app decides, and tells each id once.
   * `text` is one line about it, as text of the factory. Write no title: the app writes the factory's name and the reason, so the
   * factory has to be in the last `status_show`. `customers`: the product does not work for the people who use it. Only then a message
   * does not wait until twenty minutes have gone since the last one, and only something that is stuck can be that. An answer does not
   * wait for them either.
   */
  notice_show: { form: { id: Id; factory: Id; kind: Why; text: string; open: Item; customers?: boolean }; answer: "shown" | "quiet" | "in_front" | "told_before" | "switched_off" }
  /** Main window. These were answered or seen elsewhere, so their messages go. */
  notice_take_back: { form: { factory: Id; ids: Id[] }; answer: null }
  /** The app keeps them, for all windows. The others hear `choices`. */
  notice_rules: { form: Rules; answer: null }
  /** `ask: true` only after the person pressed something that says so. macOS asks once in the life of the app. */
  notice_permission: { form: { ask: boolean }; answer: "allowed" | "refused" | "not_asked" | "none" }
  /**
   * The items of this window, whole, each time they change. They are shown while the window is in front. The usual items of a Mac
   * (About, Hide, Quit, Undo, Copy, Zoom In, Close Window and so on) are there already and their keys are taken. The page hears a
   * key before the menu does: call `preventDefault()` where the page acts on it, or it acts twice.
   */
  menu_show: { form: { menus: Menu[] }; answer: null }
  /** Another window at an address of the page, from "#/" on. */
  window_open: { form: { address: string }; answer: null }
  /** The main window is only hidden, and its page goes on. */
  window_close: { form: {}; answer: null }
  /** Two quick presses on the bar at the top. No page calls it itself: `bar.js`, which the app puts into every page, does. */
  bar_twice: { form: {}; answer: null }
  /** Null: the person chose nothing. To read files, use `<input type="file">`, which opens the same window. */
  path_choose: { form: { what: "file" | "folder" }; answer: { path: string } | null }
  /** Use `saveFile()` below, which makes these three calls. */
  file_save: { form: { name: string }; answer: { file: number; name: string } | null }
  file_write: { form: { file: number; base64: string }; answer: null }
  file_done: { form: { file: number; keep: boolean }; answer: null }
  /** Marks the next place and scrolls there. */
  find_in_page: { form: { text: string; back: boolean }; answer: { found: boolean } }
  /** 0.5 to 3. The app keeps it for this window. */
  zoom_set: { form: { to: number }; answer: null }
  /**
   * How large the text of the pages is against the usual size, 0.5 to 4. Say it at the start and when it changes: the windows of the system in
   * which a person says yes or types a secret are as large, and so is the bar by which a window behind others can be taken.
   */
  text_size: { form: { times: number }; answer: null }
  /**
   * Opens a window of the system in which the person types the secret. The page never gets it, and never asks for one itself.
   * The window that asks has to be in front, so call it from a click. Write down what it is for with `secrets.prepare` before.
   */
  secret_put: { form: AskSecret; answer: { done: "saved"; place?: { in: "keychain"; service: string; account: string } } | { done: "closed" } }
  /**
   * Opens a window of the system that shows what a yes would do, and has macOS find out who sits there. `text` is the `text` of a request
   * (`asks.get`), letter for letter: the yes counts for exactly these bytes. Send `answer` with `asks.settle` as `{ kind: "app", answer }`.
   * "unknown": this Mac has no key for that factory and person, so begin with `yes_key`. The window that asks has to be in front.
   */
  yes_ask: { form: { text: string }; answer: { done: "signed"; answer: string } | { done: "closed" } | { done: "unknown" } }
  /**
   * How this app says yes at one of its factories: "here", or the connection. The app asks that factory whose key it is, and makes itself known there
   * when the person has no way yet. When `id` is not in `proofs.list` then, let the app in with `proofs.add`, as `{ kind: "app", name, answer: key }`.
   * `lost`: the person says that all other ways are lost. The app asks them that itself, the factory hears it, and it counts after a day. After "not
   * now" the answer is the same as without it. A factory that is reached over https does not take it.
   */
  yes_key: { form: { at: "here" | Id; lost?: true }; answer: { id: string; key: string; name: string } }
  choice_set: { form: { name: "login" | "menu_bar"; to: boolean } | { name: "key"; to: string | null }; answer: Choices }
  /** The settings of macOS for the app's messages, or for what starts at sign-in. */
  settings_open: { form: { at: "notices" | "login" }; answer: null }
  update_check: { form: {}; answer: { state: "off" } | { state: "newest" } | { state: "newer"; version: string; notes: string } }
  /** What a report of a problem can hold: the app's own lines, without anything of a project. Show it before it goes anywhere. */
  problem_facts: { form: {}; answer: { version: string; system: string; processor: string; lines: string[] } }
  /**
   * Takes the app off this Mac. The app asks the person itself, twice, in windows of its own: whether, and whether the factory of this Mac goes
   * to the Trash as well. `goes`: it closes in a moment. The page only says beforehand what goes and what stays.
   */
  take_off: { form: {}; answer: { goes: boolean } }

  // ── Factories on other computers ──
  // The forms are those of shell/connect/contract. The app keeps the sign-in of each one, and no page gets it. Adding, changing and taking away
  // work only in a window that is in front.

  /** Sends `ConnectionView[]` as text to an outlet, now and after every change. */
  connections_watch: { form: { to: string }; answer: null }
  /** Adds one, step by step: with what was typed, or for one that is there and needs a new code or another look at its key. */
  add_start: { form: { typed: string } | { again: Id }; answer: AddStep }
  add_reply: { form: { attempt: string; reply: AddReply }; answer: AddStep }
  add_cancel: { form: { attempt: string }; answer: null }
  connection_change: { form: { connection: Id; name: string } | { connection: Id; off: boolean }; answer: null }
  connection_try: { form: { connection: Id }; answer: null }
  /** Asks the person in a window of the app, signs this device out there when it can, and forgets that factory here. Null: the person kept it. */
  connection_remove: { form: { connection: Id }; answer: { signedOutThere: boolean; erasedHere: boolean } | null }
  /** Use `askFar()` of door.ts, which makes these two calls. */
  factory_ask: { form: { connection: Id; method: string; path: string; headers: Record<string, string>; body: string | null; to: string }; answer: null }
  factory_stop: { form: { to: string }; answer: null }
}

export type DesktopEvent =
  /** Show this. A link can come from any program or page: only show it, and press or confirm nothing. */
  | { event: "open"; item: Item; from: "notice" | "link" | "menu_bar" }
  /** An item of this window's menu. */
  | { event: "menu"; id: Id }
  /** Pressed in the menu bar, to the main window. Ask the factory, then send `status_show`, also when it said no. */
  | { event: "factory"; factory: Id; do: "pause" | "continue" }
  /** To the main window. Open connections may be dead: ask again. */
  | { event: "woke"; slept: number }
  | { event: "zoom"; to: number }
  /** This window has a screen of its own from now on, or has it no more. */
  | { event: "full"; on: boolean }
  /** Changed in another window. Ask `desktop_info` again. */
  | { event: "choices" }

// ── How ──────────────────────────────────────────────────────────────────────

type Inside = {
  invoke(name: string, form: unknown): Promise<unknown>
  transformCallback(run: (message: unknown) => void): number
}

const inside = (): Inside | undefined => (globalThis as { __TAURI_INTERNALS__?: Inside }).__TAURI_INTERNALS__

export const inApp = (): boolean => inside() !== undefined

export async function call<Name extends keyof Calls>(name: Name, form: Calls[Name]["form"]): Promise<Calls[Name]["answer"]> {
  const app = inside()
  if (!app) throw new Error("This works only in the desktop app.")
  try {
    return (await app.invoke(name, form)) as Calls[Name]["answer"]
  } catch (why) {
    throw why instanceof Error ? why : new Error(typeof why === "string" ? why : "The app did not do this.")
  }
}

let info: Promise<Info> | undefined

/** Whether this app knows a call. False in a browser, and in an app that is older than the page. */
export async function can(name: keyof Calls): Promise<boolean> {
  if (!inApp()) return false
  info ??= call("desktop_info", {})
  return info.then(
    (known) => known.calls.includes(name),
    () => {
      info = undefined
      return false
    },
  )
}

/** Hears the app. Call it once for each page, when it is ready to show something: what happened before waits. */
export async function watch(on: (event: DesktopEvent) => void): Promise<void> {
  const app = inside()
  if (!app) return
  // Tauri numbers what it sends, because two messages can overtake each other.
  const early = new Map<number, DesktopEvent>()
  let next = 0
  const id = app.transformCallback((sent) => {
    const { index, message } = sent as { index: number; message?: DesktopEvent }
    if (message === undefined) return
    early.set(index, message)
    for (let event = early.get(next); event; event = early.get(next)) {
      early.delete(next++)
      on(event)
    }
  })
  await call("desktop_watch", { to: `__CHANNEL__:${id}` })
}

/** A multiple of three, so that pieces of base64 can be joined. */
const PIECE = 3 * 256 * 1024

function pack(bytes: Uint8Array): string {
  let text = ""
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return btoa(text)
}

/** Asks where, and writes it there piece by piece. Gives the name that the person chose, or null when they chose none. */
export async function saveFile(name: string, content: Blob | string): Promise<string | null> {
  const place = await call("file_save", { name })
  if (!place) return null
  const all = typeof content === "string" ? new Blob([content]) : content
  let keep = false
  try {
    for (let at = 0; at < all.size; at += PIECE) {
      const piece = new Uint8Array(await all.slice(at, at + PIECE).arrayBuffer())
      await call("file_write", { file: place.file, base64: pack(piece) })
    }
    keep = true
  } finally {
    await call("file_done", { file: place.file, keep })
  }
  return place.name
}

/** A link that opens this in the app. It works for whoever has the same factory under the same id, and can only show. */
export function linkTo(item: Item): string {
  if (item.kind === "home") return "daychain://open/home"
  if (item.kind === "factory") return `daychain://open/${item.factory}`
  return `daychain://open/${item.factory}/${item.kind}/${item.id}${item.in ? `?in=${item.in}` : ""}`
}
