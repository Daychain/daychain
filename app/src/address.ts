// The address of a place: which factory, which page or goal, which tab. And what must not stay in it.

import type { Id } from "@protocol"

export type Route = {
  /** The factory. Missing in links from before the app could hold several: those mean the one that is showing. */
  factory?: string
  ws: Id | null
  /** The room: a page by its kind, or "goal:<id>" in a project. Without one it is the room of the project. */
  room?: string
  /** The tab that is in front. */
  conv: string
  /** A second tab, in the pane beside it. Links from before the workbench have one. */
  pane: string
  /** The workstream of the tab, when it is another than the one whose panes it stands in. */
  of?: Id
}

const enc = (part: string) => encodeURIComponent(part).replace(/%3A/gi, ":")

function dec(part: string | undefined): string {
  if (!part) return ""
  try {
    return decodeURIComponent(part)
  } catch {
    return ""
  }
}

/** Reads "#/f/<factory>/w/<workstream>/r/<room>/c/<tab>/p/<tab beside it>". Missing parts stay empty. */
export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#?\/?/, "").split("/")
  const route: Route = { ws: null, conv: "", pane: "" }
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const value = dec(parts[i + 1])
    if (!value) continue
    if (parts[i] === "f") route.factory = value
    else if (parts[i] === "w") route.ws = value
    else if (parts[i] === "r") route.room = value
    else if (parts[i] === "c") route.conv = value
    else if (parts[i] === "p") route.pane = value
    else if (parts[i] === "o") route.of = value
  }
  return route
}

export function formatRoute(route: Route): string {
  const factory = route.factory ? `/f/${enc(route.factory)}` : ""
  if (!route.ws && !route.room) return `#${factory || "/"}`
  const ws = route.ws ? `/w/${enc(route.ws)}` : ""
  const room = route.room ? `/r/${enc(route.room)}` : ""
  const conv = route.conv ? `/c/${enc(route.conv)}` : ""
  const pane = route.pane ? `/p/${enc(route.pane)}` : ""
  const of = route.of && route.of !== route.ws ? `/o/${enc(route.of)}` : ""
  return `#${factory}${ws}${room}${conv}${pane}${of}`
}

/**
 * Splits the fragment the app was opened with into the things that must not stay in the
 * address (a token, the shell flag) and the place. "#token=abc&shell=1", "#shell=1" and
 * "#/w/demo/c/chat&shell=1" are all understood.
 */
export function readBootHash(hash: string): { token: string | null; shell: boolean; rest: string } {
  let token: string | null = null
  let shell = false
  const rest: string[] = []
  for (const part of hash.replace(/^#/, "").split("&")) {
    if (part.startsWith("token=")) token = dec(part.slice(6)) || null
    else if (part === "shell=1") shell = true
    else if (part) rest.push(part)
  }
  return { token, shell, rest: rest.length ? `#${rest.join("&")}` : "" }
}

/** Reads the address, and takes a token or the shell flag out of it at once so neither enters history. */
export function takeBootHash(): ReturnType<typeof readBootHash> {
  const boot = readBootHash(location.hash)
  if (boot.token || boot.shell) history.replaceState(history.state, "", location.pathname + location.search + boot.rest)
  return boot
}

/**
 * What to do with a token that stands in the address. A device without a token takes it. A device
 * that holds one keeps it and only notes the new one: any page or link can send a tab to an address
 * with a token in it, and a wrong one must not cost the device the token it has. So does one that
 * still has what somebody typed: the link may be for another person.
 */
export function takeToken(held: string | null, fromAddress: string | null, known = false): { token: string | null; offered: string | null } {
  if (!fromAddress || fromAddress === held) return { token: held, offered: null }
  return held || known ? { token: held, offered: fromAddress } : { token: fromAddress, offered: null }
}
