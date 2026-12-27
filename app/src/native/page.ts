// The page of the factory for a yes with a passkey, for a plain browser and for whoever has no app. A passkey belongs to a name such as "localhost",
// so the page stands there also when the app stands at 127.0.0.1.

import type { Factory } from "../factory"

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"])

/** Where this factory has its page, or null when no browser would make a passkey there. */
export function pageOf(factory: Factory): string | null {
  const where = factory.seat.get().where
  // A factory behind a path is one of several under this address, and its page is not at the root of it.
  if (typeof location === "undefined" || where !== location.host) return null
  if (LOOPBACK.has(location.hostname)) return `http://localhost${location.port ? `:${location.port}` : ""}`
  return location.protocol === "https:" ? location.origin : null
}

const open = (url: string): void => void window.open(url, "_blank", "noopener,noreferrer")

/**
 * Opens the page that makes a passkey for this browser. What signs this window in stays here: the page gets a code that works once, for two minutes,
 * behind the "#", where no server and no list of pages sees it. Afterwards it leads on to the request with this `code`.
 * Gives a sentence when it did not work.
 */
export async function openNewPasskey(factory: Factory, code?: string): Promise<string | null> {
  const page = pageOf(factory)
  const { token } = factory.login.get()
  if (!page || !token) return "A passkey can be made only where Daychain is opened with https, or on the computer of the factory."
  try {
    const answer = await factory.door("/confirm/new/ticket", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}" })
    const said = (await answer.json()) as { once?: string; says?: string }
    if (!answer.ok || !said.once) return said.says ?? "The factory could not open the page for it."
    open(`${page}/confirm/new#${encodeURIComponent(said.once)}${code ? `/${encodeURIComponent(code)}` : ""}`)
    return null
  } catch {
    return "The factory does not answer. Try it again in a moment."
  }
}
