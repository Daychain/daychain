// What was just sent and is not in the room yet. It stands there at once, with "Sending" below it, so writing goes on while
// the factory writes it down. When it does not arrive the words go back into the field: nothing waits here to be sent later.

import type { Input, Output } from "../../../api/operations"
import type { Id } from "@protocol"
import { useCalls, wordsOf, type Ask, type Calls, type ChangeName, type Problem, type Sent } from "../calls"
import type { Factory } from "../factory"
import { createStore, useStore, type Store } from "../store"
import { useName } from "../ask/name"
import { useFactory } from "../here"
import { heldPerson } from "../factory"

export type Message = Output<"messages.post">
export type Post = Input<"messages.post">
export type Out = { key: string; place: string; at: number; text: string; /** Those who read it, by their ids. */ to: readonly Id[]; quotes?: Message["quotes"]; is: "sending" | "unsure" | "there"; message?: Message }
/** Why something did not arrive, said beside the field. */
export type Missed = { says: string; ask?: Ask }

type Box = { whose: string | null; out: Store<readonly Out[]>; missed: Store<Record<string, Missed>> }
const boxes = new WeakMap<Factory, Box>()
/** What is on its way belongs to who wrote it. Another person who signs in here begins with an empty one. */
const boxOf = (factory: Factory): Box => {
  const had = boxes.get(factory)
  const whose = heldPerson(factory.id)
  if (had && (had.whose === whose || had.whose === null)) return Object.assign(had, { whose })
  const box = { whose, out: createStore<readonly Out[]>([]), missed: createStore<Record<string, Missed>>({}) }
  boxes.set(factory, box)
  return box
}

const NONE: readonly Out[] = []
let count = 0

/** The last words about a change, whichever way it took. */
export async function settled<T>(first: Awaited<ReturnType<Calls["change"]>>, mark?: (is: "unsure" | "asks", ask?: Ask) => void): Promise<{ data: T } | { why: Problem }> {
  let heard = first
  if (heard.got === "unsure") {
    mark?.("unsure")
    heard = await heard.end
  }
  let sent = heard as Sent<unknown>
  if (sent.got === "ask") {
    mark?.("asks", sent.ask)
    sent = await sent.end
  }
  if (sent.got === "data") return { data: sent.data as T }
  if (sent.got === "job") return { data: (await sent.end).result as T }
  return { why: (sent as { why: Problem }).why }
}

/** `place`: the room or the thread whose field it is. */
export function useOutbox(place: string) {
  const factory = useFactory()
  const calls = useCalls()
  const name = useName()
  const box = boxOf(factory)
  const { out, missed } = box
  // The list is a new one with every change, and the messages of this place mostly are not.
  const all = useStore(out, (now) => now)
  const mine = all.some((each) => each.place === place) ? all.filter((each) => each.place === place) : NONE
  const why = useStore(missed, (now) => now[place])

  /** Null: it did not arrive, and the words go back into the field. Undefined: whoever wrote them is not here any more. */
  const post = async (input: Post, shown: { quotes?: Message["quotes"]; to: readonly Id[] }): Promise<Message | null | undefined> => {
    const key = `out-${++count}`
    const change = (more: Partial<Out>) => out.set((now) => now.map((each) => (each.key === key ? { ...each, ...more } : each)))
    missed.set(({ [place]: _gone, ...rest }) => rest)
    out.set((now) => [...now, { key, place, at: Date.now(), text: input.text, is: "sending", ...shown }])
    const end = await settled<Message>(await calls.change("messages.post" as ChangeName, input as never, { says: "Your message" }), (is) => is === "unsure" && change({ is }))
    if (boxOf(factory) !== box) return undefined
    if ("data" in end) {
      change({ is: "there", message: end.data, at: end.data.at })
      return end.data
    }
    out.set((now) => now.filter((each) => each.key !== key))
    const { what, now } = wordsOf(end.why, name)
    missed.set((all) => ({ ...all, [place]: { says: [what, now].filter(Boolean).join(" ") } }))
    return null
  }
  /** These are in the room now. */
  const arrived = (ids: ReadonlySet<Id>) => {
    if (out.get().some(({ message }) => message && ids.has(message.id))) out.set((now) => now.filter(({ message }) => !message || !ids.has(message.id)))
  }
  const heard = () => missed.set(({ [place]: _gone, ...rest }) => rest)
  return { mine, why, post, arrived, heard }
}
