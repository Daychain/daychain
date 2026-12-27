// Putting the value of a key in. This page never has it: it says which key is meant, and the value is typed in a window of the
// desktop app, or for the command on the computer of the factory. All that comes back is whether it was saved.

import { useEffect, useState } from "react"
import { call, can } from "../../../shell/ui/calls"
import type { Factory } from "../factory"
import { factories } from "../here"
import { nameFor } from "../native/show"
import type { Putting } from "./asked"

/** `window`: this app has one, and the factory is on this computer. `command`: only the command can. */
type Door = "window" | "command"
export function useKeyDoor(factory: Factory): Door | null {
  const [door, setDoor] = useState<Door | null>(null)
  useEffect(() => {
    let here = true
    // The app hands a value only to the factory that it runs itself.
    void (factory === factories.get()[0] ? can("secret_put").catch(() => false) : Promise.resolve(false)).then((yes) => here && setDoor(yes ? "window" : "command"))
    return () => void (here = false)
  }, [factory])
  return door
}

const line = (text: string, most: number): string => text.replace(/\s+/g, " ").trim().slice(0, most)

/** Opens the window. It says itself what is asked, so nothing of this page has to be believed there. */
export async function typeKey(factory: Factory, { do: what, name, about, hosts, kind }: Putting): Promise<{ is: "saved" | "closed" } | { is: "no"; why: string }> {
  try {
    const { done } = await call("secret_put", { do: what, factory: nameFor(factory.id), name, kind, about: line(about, 200) || name, hosts: [...hosts], to: "service" })
    return { is: done }
  } catch (why) {
    return { is: "no", why: why instanceof Error && why.message ? why.message : "The window could not be opened." }
  }
}

/** For between two quotes in a shell. The words can come from a public list, and somebody is going to paste them into a terminal. */
const quoted = (text: string): string => `"${line(text, 200).replace(/[^\p{L}\p{N} .,:/@+-]/gu, "")}"`
const isHostName = (host: string): boolean => /^[a-z\d](?:[a-z\d.-]*[a-z\d])?(?::\d+)?$/.test(host) && host.length <= 300
/** What to type on the computer of the factory. It asks for the value there and does not show it. `known`: the factory has it written down what it is for. */
export function commandFor({ name, about, hosts }: Pick<Putting, "name" | "about" | "hosts">, known: boolean): string {
  if (known) return `daychain key:add ${name}`
  return ["daychain key:add", name, ...(about.trim() ? [`--about ${quoted(about)}`] : []), ...hosts.filter(isHostName).map((host) => `--hosts ${host}`)].join(" ")
}

// ── What stands in the form ──────────────────────────────────────────────────

/** A name as the files of a factory use it: "Mail service" becomes MAIL_SERVICE. */
export const nameFrom = (title: string): string => title.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s-]+/g, "_").toUpperCase().replace(/^(?=[\d_])/, "KEY_").slice(0, 100)
/** The window takes no other. A key that came another way can have small letters, and then the command puts a new value in. */
export const isName = (name: string): boolean => /^[A-Z][A-Z0-9_]*$/.test(name) && name.length <= 100

/** The addresses in a text, one for each line or with commas between them. "https://api.example.com/v1" is one as well: only its host counts. */
export function hostsIn(text: string): { hosts: string[]; wrong: string[] } {
  const parts = text.split(/[\s,]+/).filter(Boolean).map((each) => each.replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase())
  const good = (host: string): boolean => isHostName(host) && host.includes(".")
  return { hosts: [...new Set(parts.filter(good))], wrong: parts.filter((each) => !good(each)) }
}
/** The addresses that a sentence of the factory names: "What agents write into a call goes to mcp.example.com." */
export const hostsNamed = (says: readonly string[]): string[] => [...new Set(says.flatMap((each) => each.toLowerCase().match(/\b(?:[a-z\d-]+\.)+[a-z]{2,}(?::\d+)?\b/g) ?? []))]
/** Where something goes, as names of servers where the factory says them, and else in its own words. */
export const sayGoes = (sends: readonly string[]): string => hostsNamed(sends).join(", ") || sends.join(" ")
