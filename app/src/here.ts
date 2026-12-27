// Which factories the app holds, and how a screen gets its own.

import { createContext, useContext } from "react"
import type { Id, Role } from "@protocol"
import { call, inApp } from "../../shell/ui/calls"
import { takeBootHash, takeToken } from "./address"
import type { Fetcher } from "./api"
import { createFactory, HERE, heldPerson, heldToken, RANK, type Factory } from "./factory"
import { readPref, writePref } from "./prefs"
import { dataOf, emptyData, type AppState, type LoadState, type WorkstreamData } from "./state"
import { createStore, useStore } from "./store"

/** What the address said when the window opened. It is read once, and nothing secret stays in it. */
export const opened = takeBootHash()

/** The way to a factory that answers under the same address as these pages. `base` is the path in front of its routes. */
const web = (base: string): Fetcher => (path, init) => fetch(base + path, init)

/**
 * In the desktop app the service has to prove itself again after each break, before anything goes there: when it stopped,
 * another program may have taken its place, and every call carries the sign-in. The app keeps the key for that proof; a page
 * cannot do it alone. A browser has no such key and does as it always did.
 */
export function proving(door: Fetcher, prove: () => Promise<boolean>): Fetcher {
  let proof: Promise<boolean> | null = null
  const lost = () => void (proof = null)
  const ask = () => {
    const asked = prove().catch(() => false)
    proof = asked
    // A no is asked again with the next call.
    void asked.then((good) => !good && proof === asked && lost())
    return asked
  }
  const guarded: Fetcher = async (path, init) => {
    if (!(await (proof ?? ask()))) throw new TypeError("Something else answers where the factory was.")
    try {
      return await door(path, init)
    } catch (error) {
      if (!init?.signal?.aborted) lost()
      throw error
    }
  }
  return Object.assign(guarded, { lost })
}

const nameOf = (id: string, given: string) => readPref(`name/${encodeURIComponent(id)}`) ?? given

const held = heldToken(HERE)
const boot = takeToken(held, opened.token, heldPerson(HERE) !== null)
if (boot.token && boot.token !== held) writePref("token", boot.token)

/** The factory these pages come from. */
export const here = createFactory({ id: HERE, name: nameOf(HERE, "This factory"), where: typeof location === "undefined" ? "" : location.host, door: inApp() ? proving(web(""), () => call("service_prove", {})) : web(""), login: boot })

/**
 * More factories under the same address, each behind a path of its own: "garden=/f/garden,studio=/f/studio". Set at
 * build time, for work on the app with several of them. The desktop app gets its list from its native layer instead.
 */
const more = String(import.meta.env.VITE_FACTORIES ?? "")
  .split(",")
  .filter(Boolean)
  .map((each) => {
    const [name = "", path = ""] = each.split("=")
    const id = name.toLowerCase()
    return createFactory({ id, name: nameOf(id, name), where: `${location.host}${path}`, door: web(path) })
  })

export const factories = createStore<Factory[]>([here, ...more])
export const factoryOf = (id: string | undefined): Factory | null => factories.get().find((each) => each.id === id) ?? null

/** Takes a factory off this device. The one these pages come from stays. */
export function removeFactory(id: string): void {
  const factory = factoryOf(id)
  if (!factory || factory === here) return
  factory.signOut()
  writePref(`name/${encodeURIComponent(id)}`, null)
  factories.set((all) => all.filter((each) => each !== factory))
}

/** The person's own name for a factory. An empty one puts the first back. */
export function renameFactory(factory: Factory, name: string): void {
  const next = name.trim().slice(0, 60)
  writePref(`name/${encodeURIComponent(factory.id)}`, next || null)
  factory.seat.set((seat) => ({ ...seat, name: next || (factory === here ? "This factory" : factory.id) }))
}

// ── In a screen ──────────────────────────────────────────────────────────────

/** The factory a screen belongs to. Outside of any it is the one the pages come from. */
export const FactoryContext = createContext<Factory>(here)
export const useFactory = (): Factory => useContext(FactoryContext)

export function useApp<S>(select: (state: AppState) => S): S {
  return useStore(useFactory().app, select)
}

/** Whether the person may do what this role may. Null while the factory has not said who they are: then nobody is told that they may not. */
export function useMay(role: Role): boolean | null {
  const mine = useApp((state) => state.me?.user.role ?? null)
  return mine === null ? null : RANK[mine] >= RANK[role]
}

/** One workstream's data. Always the same empty object while nothing is known. */
export function useData(ws: Id | null): WorkstreamData {
  return useApp((state) => dataOf(state, ws) ?? emptyData)
}

export function useLoad(key: string | null): LoadState | undefined {
  return useApp((state) => (key ? state.loads[key] : undefined))
}
