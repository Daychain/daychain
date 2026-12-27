// Factories on other computers, over the ssh that a person has already. Only the native layer of the desktop app can do that:
// a page cannot reach another computer. The forms are those of shell/connect/contract. As long as the app does not offer them,
// `useConnect` is null and nothing of it is drawn.

import { useMemo } from "react"
import { inApp } from "../../../shell/ui/calls"
import type { AddReply, AddStep, ConnectionId, ConnectionView } from "../../../shell/connect/contract/client-contract"
import { native } from "../native"
import { createStore, useStore } from "../store"

export type { AddReply, AddStep, ConnectionView }

export type Connect = {
  start: (typed: string) => Promise<AddStep>
  /** For one that is in the list already: a new code, or a key that has to be compared. */
  again: (id: ConnectionId) => Promise<AddStep>
  reply: (attempt: string, reply: AddReply) => Promise<AddStep>
  cancel: (attempt: string) => Promise<void>
  rename: (id: ConnectionId, name: string) => Promise<void>
  turn: (id: ConnectionId, off: boolean) => Promise<void>
  tryNow: (id: ConnectionId) => Promise<void>
  /** The app asks the person first, in a window of its own. Then it signs this device out there when it can, and forgets it here. It says which of the two it could do. Null: they kept it. */
  remove: (id: ConnectionId) => Promise<{ signedOutThere: boolean; erasedHere: boolean } | null>
}

/** All of them, or none: a way that ends in the middle is worse than no way. */
const NAMES = ["add_start", "add_reply", "add_cancel", "connections_watch", "connection_change", "connection_remove", "connection_try"] as const
type Inside = { invoke: (name: string, form: unknown) => Promise<unknown>; transformCallback: (run: (sent: unknown) => void) => number }

const ask = async <T>(name: (typeof NAMES)[number], form: object): Promise<T> => {
  const app = (globalThis as { __TAURI_INTERNALS__?: Inside }).__TAURI_INTERNALS__
  if (!app) throw new Error("This works only in the desktop app.")
  return (await app.invoke(name, form)) as T
}

const CONNECT: Connect = {
  start: (typed) => ask("add_start", { typed }),
  again: (again) => ask("add_start", { again }),
  reply: (attempt, reply) => ask("add_reply", { attempt, reply }),
  cancel: (attempt) => ask("add_cancel", { attempt }),
  rename: (connection, name) => ask("connection_change", { connection, name }),
  turn: (connection, off) => ask("connection_change", { connection, off }),
  tryNow: (connection) => ask("connection_try", { connection }),
  remove: (connection) => ask("connection_remove", { connection }),
}

/** How this window adds a factory on another computer. Null: it cannot. */
export function useConnect(): Connect | null {
  const all = useStore(native, ({ info }) => inApp() && !!info && NAMES.every((name) => (info.calls as readonly string[]).includes(name)))
  return all ? CONNECT : null
}

// ── The list that the app keeps ──────────────────────────────────────────────

/** `native/far.ts` makes a factory of these pages for each one in it. */
export const views = createStore<readonly ConnectionView[]>([])
let watched = false

const isList = (value: unknown): value is ConnectionView[] => Array.isArray(value) && value.every((each) => !!each && typeof each.id === "string" && typeof each.name === "string" && typeof each.where === "string" && typeof each.state?.is === "string")

/** Hears the list once for this window. Tauri numbers what it sends, because two messages can overtake each other: only the newest counts. */
export function watch(): void {
  const app = (globalThis as { __TAURI_INTERNALS__?: Inside }).__TAURI_INTERNALS__
  if (watched || !app) return
  watched = true
  let last = -1
  const id = app.transformCallback((sent) => {
    const { index, message } = sent as { index: number; message?: unknown }
    if (typeof message !== "string" || index < last) return
    last = index
    try {
      const list: unknown = JSON.parse(message)
      if (isList(list)) views.set(list)
    } catch {
      // A list that cannot be read changes nothing: the last good one stays.
    }
  })
  ask("connections_watch", { to: `__CHANNEL__:${id}` }).catch(() => void (watched = false))
}

/** The factories on other computers that this app knows, also those that do not answer. */
export function useViews(): readonly ConnectionView[] {
  const can = useConnect() !== null
  useMemo(() => can && watch(), [can])
  return useStore(views, (list) => list)
}
