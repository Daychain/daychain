// The key with which this app on this Mac says yes for you. macOS keeps it and asks for your finger, your watch or your password each time
// (shell/README.md, "The yes from the app"). Each factory has one of its own, and it counts there once the factory knows it.

import { call, can, inApp } from "../../../shell/ui/calls"
import { callsOf, type Output } from "../calls"
import { HERE, type Factory } from "../factory"
import { createStore, useStore, type Store } from "../store"

export type Way = Output<"proofs.list">["items"][number]
/** What this app is called at a factory: the number, the public half, and the name of this Mac. */
export type Card = { id: string; key: string; name: string }

export type AppKey =
  /** Not asked yet, or the factory did not answer. Never so in a browser. */
  | { is: "unknown" }
  /** Pages in a browser, or an app or a factory that is older than this. The yes is given on the page of the factory. */
  | { is: "none" }
  | { is: "ready"; card: Card }
  /** Somebody said here that all other ways are lost. It counts from then on. */
  | { is: "late"; card: Card; from: number }
  /** You have other ways, and one of them has to let this app in. */
  | { is: "stranger"; card: Card; others: Way[] }
  /** This Mac cannot keep one, or your first way needs a new sign-in. `why` is a sentence. */
  | { is: "not"; why: string }

const UNKNOWN: AppKey = { is: "unknown" }
const NONE: AppKey = { is: "none" }
const all = new WeakMap<Factory, { store: Store<AppKey>; going: Promise<AppKey> | null }>()
function at(factory: Factory) {
  let kept = all.get(factory)
  if (!kept) all.set(factory, (kept = { store: createStore<AppKey>(inApp() ? UNKNOWN : NONE), going: null }))
  return kept
}

/** Whether this window can open the window of the system for a yes. */
export const inThisApp = (): Promise<boolean> => can("yes_ask")
const counts = (way: Way): boolean => !way.counts

async function find(factory: Factory): Promise<AppKey> {
  if (!(await inThisApp())) return NONE
  const calls = callsOf(factory)
  const read = () => calls.ask("proofs.list", {})
  let list = await read()
  if (list.got === "silence") return UNKNOWN
  if (list.got === "problem") return NONE
  if (!list.data.factory || !list.data.person) return NONE
  let card: Card
  try {
    // Where the person has no way yet, the app makes itself known with this, over a way that no page has.
    card = await call("yes_key", { at: factory.id === HERE ? "here" : factory.id })
  } catch (why) {
    return { is: "not", why: why instanceof Error ? why.message : "This Mac cannot keep a key for it." }
  }
  const mine = (items: readonly Way[]): Way | undefined => items.find(({ id }) => id === card.id)
  if (!mine(list.data.items)) {
    list = await read()
    if (list.got !== "data") return UNKNOWN
  }
  const known = mine(list.data.items)
  if (known) return known.counts ? { is: "late", card, from: known.counts } : { is: "ready", card }
  const others = list.data.items.filter(counts)
  if (others.length) return { is: "stranger", card, others }
  // The app could not do it. A factory that is reached over https takes the first way only from a sign-in that is a few minutes old, and says so.
  const added = await calls.change("proofs.add", { kind: "app", name: card.name, answer: card.key }, { says: "the key of this app" })
  if (added.got === "data") return { is: "ready", card }
  return added.got === "no" ? { is: "not", why: added.why.detail } : UNKNOWN
}

/** Looks how this app stands with a factory, and makes it known there when that needs nobody. */
export function lookKey(factory: Factory): Promise<AppKey> {
  const kept = at(factory)
  kept.going ??= find(factory).catch((): AppKey => UNKNOWN).then((now) => {
    kept.going = null
    kept.store.set(now)
    return now
  })
  return kept.going
}
export const keyIn = (factory: Factory): Store<AppKey> => at(factory).store
export const useAppKey = (factory: Factory): AppKey => useStore(keyIn(factory), (now) => now)

/**
 * All other ways are lost, says the person. The app asks them that in a window of its own and tells the factory, because no page may. The factory
 * tells everybody, waits a day, and takes this app then. A sentence when it did not work.
 */
export async function lost(factory: Factory): Promise<string | null> {
  let why: string | null = null
  try {
    await call("yes_key", { at: factory.id === HERE ? "here" : factory.id, lost: true })
  } catch (error) {
    why = error instanceof Error ? error.message : "That did not work."
  }
  callsOf(factory).reads.look("proofs.list", {})
  await lookKey(factory)
  return why
}

/** Looks at every factory where somebody is signed in, now and when that changes. */
export function keepKeys(factories: Pick<Store<Factory[]>, "get" | "subscribe">): () => void {
  const seen = new Map<Factory, () => void>()
  const look = (): void => {
    for (const factory of factories.get()) {
      if (seen.has(factory)) continue
      let token: string | null = null
      const signed = (): void => {
        const now = factory.login.get().token
        if (now === token) return
        token = now
        at(factory).store.set(inApp() ? UNKNOWN : NONE)
        if (now) void lookKey(factory)
      }
      seen.set(factory, factory.login.subscribe(signed))
      signed()
    }
  }
  const stop = factories.subscribe(look)
  look()
  return () => {
    stop()
    for (const each of seen.values()) each()
  }
}

/** What the person is told about another way: "your passkey", "the app on MacBook". */
export const nameOfWay = ({ kind, name }: Way): string => (kind === "passkey" ? `your passkey “${name}”` : kind === "word" ? `your word “${name}”` : `the app on “${name}”`)
/** "your passkey, your word and the app on MacBook". */
export const listed = (names: readonly string[], word = "and"): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${word} ${names.at(-1)}`)
