// Where a person says yes to something that needs more than a press in the app. A page can press its own buttons, so a yes
// from here would prove nothing: it is given on the page of the factory itself, with a passkey, or in a terminal.

import type { Ask } from "../calls"
import type { Factory } from "../factory"

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/
const hostOf = (where: string): string => where.replace(/\/.*$/, "")

/**
 * The page for this request, or null when the factory names none that is its own. The address is only opened when it is
 * at this factory and leads to this request and nowhere else.
 */
export function confirmPage(ask: Pick<Ask, "code" | "ways">, where: string): string | null {
  for (const way of ask.ways) {
    const url = URL.canParse(way) ? new URL(way) : null
    if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== `/confirm/${ask.code}`) continue
    const mine = hostOf(where)
    // A passkey works at "localhost" and not at "127.0.0.1", so on the same computer the two names are the same place.
    if (url.host === mine || (LOCAL.test(url.hostname) && LOCAL.test(mine.replace(/:\d+$/, "")))) return url.href
  }
  return null
}

/** The same in a terminal. It is put together here, so that nothing else can stand in it. */
export const confirmCommand = ({ code }: Pick<Ask, "code">): string | null => (/^[A-Z0-9]{4,8}$/.test(code) ? `daychain confirm ${code}` : null)

export const openPage = (url: string): void => void window.open(url, "_blank", "noopener,noreferrer")
export const whereOf = (factory: Factory): string => factory.seat.get().where
