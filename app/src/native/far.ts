// Factories on other computers, as the app has them in its list, are factories of these pages: each with a way of its own, a
// store of its own and a sign-in of its own. The app keeps that sign-in, and a page never sees it: what stands here in its place
// only says that somebody is signed in, and the app leaves it out of every call.

import { askFar } from "../../../shell/ui/door"
import { views, watch, type ConnectionView } from "../factories/connect"
import { createFactory, type Factory } from "../factory"
import { factories, factoryOf } from "../here"
import { readPref, shelf, writePref } from "../prefs"

const KEPT = "kept by the app"

/** Whether somebody is signed in there. While it is only out of reach, they still are. */
const signedIn = ({ state }: ConnectionView): boolean => state.is !== "stopped" || state.why !== "signed-out"
/** The one on this computer is where these pages come from, and one that is switched off is not talked with. */
const isFar = ({ kind, state }: ConnectionView): boolean => kind !== "here" && state.is !== "off"
const own = (id: string): string | null => readPref(`name/${encodeURIComponent(id)}`)

export function farFactory(view: ConnectionView): Factory {
  return createFactory({ id: view.id, name: own(view.id) ?? view.name, where: view.where, door: (path, init) => askFar(view.id, path, init), login: { token: signedIn(view) ? KEPT : null } })
}

/** Keeps the list of factories as the app says it. Returns the function that ends it. */
export function keepFar(): () => void {
  let before = new Map<string, ConnectionView>()
  /** Switched off: what was arranged and typed there waits. */
  const resting = new Map<string, Factory>()
  let known: readonly string[] = []
  const follow = (): void => {
    const list = views.get().filter(isFar)
    const gone = [...before.keys()].filter((id) => !list.some((view) => view.id === id))
    const fresh = list.filter((view) => !factoryOf(view.id))
    for (const id of gone) {
      const factory = factoryOf(id)
      if (!factory) continue
      // Ended first, so that nothing of it is asked for any more.
      factory.stop()
      resting.set(id, factory)
      factories.set((all) => all.filter((each) => each !== factory))
    }
    // Taken off this device, by this window or another one: nothing of it stays.
    const all = views.get().map(({ id }) => id as string)
    for (const id of known.filter((id) => !all.includes(id))) {
      ;(resting.get(id)?.signOut ?? shelf(id).clear)()
      resting.delete(id)
      writePref(`name/${encodeURIComponent(id)}`, null)
    }
    known = all
    if (fresh.length) factories.set((all) => [...all, ...fresh.map((view) => resting.get(view.id) ?? farFactory(view))])
    for (const { id } of fresh) resting.delete(id)
    for (const view of list) {
      const factory = factoryOf(view.id)!
      const last = before.get(view.id)
      const name = own(view.id) ?? view.name
      const { seat, login } = factory
      if (seat.get().name !== name || seat.get().where !== view.where) seat.set({ name, where: view.where })
      if (signedIn(view) !== !!login.get().token) {
        // A new code was typed, or this device was signed out there. What was typed here waits for the same person.
        if (signedIn(view)) factory.setToken(KEPT)
        else factory.signOut("This device is not signed in there any more.")
      }
      // It answers again: nobody has to wait for the next try.
      else if (view.state.is === "ready" && last && last.state.is !== "ready") factory.tryAgain()
    }
    before = new Map(list.map((view) => [view.id, view]))
  }
  const stop = views.subscribe(follow)
  watch()
  follow()
  return stop
}
