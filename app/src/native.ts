// Whether these pages run in the desktop app, and the little that everything has to know of it. The connection itself is in
// native-link.ts, which a browser never loads. Every feature here has its way without the app too.

import { formatRoute, type Route } from "./address"
import { call, inApp, saveFile, type Info } from "../../shell/ui/calls"
import { createStore } from "./store"

export type Native = {
  /** The pages run in the desktop app, and it answered. */
  on: boolean
  info: Info | null
  /** The bar that finds a word in the window. */
  finding: boolean
}
export const native = createStore<Native>({ on: false, info: null, finding: false })

/** Another window with a place in it. */
export function newWindow(route: Route): void {
  const address = formatRoute(route)
  if (inApp()) void call("window_open", { address }).catch((why: Error) => console.error("No new window.", why))
  else window.open(`${location.origin}${location.pathname}${address}`, "_blank", "noopener")
}

/** Gives the person a file. Resolves to its name, or null when they did not want it. */
export async function saveAs(name: string, text: string): Promise<string | null> {
  if (inApp()) return saveFile(name, text)
  const link = document.createElement("a")
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  return name
}
