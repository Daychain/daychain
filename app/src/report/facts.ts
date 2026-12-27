// The few facts that go along with a report. Each is read where only the app writes: never the title of a goal, the name of
// a project or an address, because those are the owner's.

import { activeTab } from "../bench/tree"
import type { Factory } from "../factory"
import { native } from "../native"
import { initialState } from "../state"
import { goalIn, typeOf } from "../tabs"

const NAMES: readonly [RegExp, string][] = [[/Edg\/(\d+)/, "Edge"], [/Firefox\/(\d+)/, "Firefox"], [/Chrome\/(\d+)/, "Chrome"], [/Version\/(\d+)[\d.]* .*Safari/, "Safari"]]

/** In which program this page runs. */
export function throughOf(agent = navigator.userAgent): string {
  const { info } = native.get()
  if (info) return `in the app ${info.version} on ${info.system}`
  for (const [find, name] of NAMES) {
    const found = find.exec(agent)
    if (found) return `in ${name} ${found[1]}`
  }
  return "in a browser"
}

/** What this kind of page is called. The type is asked without a factory and without a thing, so it can name neither. */
function kindOf(id: string): string {
  try {
    return typeOf(id)?.title({ workstream: "", arg: "", state: initialState }) || "A page"
  } catch {
    return "A page"
  }
}

export function pageOf({ bench }: Factory): string {
  const { room } = bench.store.get()
  const tab = activeTab(bench.activePane())
  const front = tab ? kindOf(tab.id) : null
  if (goalIn(room)) return front ? `The page of a goal, with “${front}” in front` : "The page of a goal"
  const page = room === "" ? "Messages" : kindOf(room)
  return front && front !== page ? `The page “${page}”, with “${front}” in front` : `The page “${page}”`
}

export function windowOf(): string {
  const dark = getComputedStyle(document.documentElement).colorScheme === "dark" || (document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)
  const text = Math.round((parseFloat(getComputedStyle(document.documentElement).fontSize) / 16) * 100)
  return `A window of ${window.innerWidth} by ${window.innerHeight}, ${dark ? "dark" : "light"}${text && text !== 100 ? `, text at ${text} percent` : ""}`
}
