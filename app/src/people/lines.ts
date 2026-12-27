// The lines that connect a program with this factory. They are the ones of `daychain connect` in integrations/, and what
// stands in them is what is true here: the address of this factory, and the name that it gets on the other computer.

import { settingsFor, type Connectable } from "./programs"

export { settingsFor }

/** How another computer gets to a factory: its address, or a login on its computer. Null: it cannot yet. */
export type Way = { address: string; name: string } | null

const LOOPBACK = /^(?:localhost|.*\.localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)$/i
/** Whether an address means the computer that asks, whichever that is. */
export function onlyHere(address: string): boolean {
  try {
    return LOOPBACK.test(new URL(address.includes("://") ? address : `http://${address}`).hostname)
  } catch {
    return true
  }
}

/** The command takes an address with https, or a login on a server. Anything else it refuses, so no line is shown for it. */
export function wayTo(address: string | null | undefined, name: string): Way {
  const clean = (address ?? "").trim().replace(/\/+$/, "")
  const login = /^[\w.-]+@[\w.-]+(?:[/:][\w./-]+)?$/.test(clean)
  if (!login && (!/^https:\/\//i.test(clean) || onlyHere(clean))) return null
  return { address: clean, name }
}

/** For a shell: only what has a letter that means something there is put in quotes. */
export const quoted = (text: string): string => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`)

export type Step = { says: string; line: string }

/** On the computer of the factory there is one line. Anywhere else the factory is named first, and that computer signs in once. */
export function stepsFor(of: Pick<Connectable, "id">, way: Way): Step[] {
  if (!way) return [{ says: "Type this where it works. It shows a code, and you say yes here.", line: `daychain connect ${of.id}` }]
  const at = quoted(way.name)
  return [
    { says: "Tell that computer where the factory is.", line: `daychain factories:add ${quoted(way.address)} --name ${at}` },
    { says: "Sign it in. It asks for a code from here.", line: `daychain sign-in --at ${at}` },
    { says: "Connect the program. It shows a code, and you say yes here.", line: `daychain connect ${of.id} --at ${at}` },
  ]
}

/** What a program is called when it asks: small letters and dashes, as the command makes it. */
export const asName = (typed: string): string => typed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60)

/** One address for programs that come by the web instead of a command. */
export const doorOf = (address: string): string => `${address.replace(/\/+$/, "")}/mcp`
export const webOf = (address: string): string => `${address.replace(/\/+$/, "")}/api/v1`
