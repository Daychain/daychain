// Reads what a person types for the place of a factory, and says it back. The login on a server follows the rules of the app
// (shell/connect/src/typed.rs), and the test uses the same examples: what does not fit is refused, so it can never become an instruction to ssh.

import type { Place } from "../../shell/connect/contract/client-contract"

export type Login = { user: string | null; host: string; port: number | null }

const WORD = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/, V6 = /^[0-9A-Fa-f:.]{2,45}$/
const portOf = (text: string): number | null => (/^[1-9]\d{0,4}$/.test(text) && Number(text) <= 65_535 ? Number(text) : null)

export function readLogin(typed: string): Login | null {
  const at = typed.indexOf("@"), user = at < 0 ? null : typed.slice(0, at), rest = at < 0 ? typed : typed.slice(at + 1)
  if (user !== null && !(user.length <= 64 && WORD.test(user) && !/\n/.test(user))) return null
  const inside = /^\[([^\]]*)\](?::(.*))?$/s.exec(rest), plain = /^([^:]*)(?::(.*))?$/s.exec(rest), found = inside ?? plain
  if (!found) return null
  const host = found[1]!, port = found[2] === undefined ? null : portOf(found[2])
  if (found[2] !== undefined && port === null) return null
  return (inside ? V6.test(host) && !/\n/.test(host) : host.length <= 253 && WORD.test(host) && !/\n/.test(host)) ? { user, host, port } : null
}
export const spelled = ({ user, host, port }: Login): string => `${user === null ? "" : `${user}@`}${serverOf({ host, port })}`
export const serverOf = ({ host, port }: Pick<Login, "host" | "port">): string => `${host.includes(":") ? `[${host}]` : host}${port === null ? "" : `:${port}`}`

/** "here", an address with https, or a login on a server with the factory's short name behind a slash when there are several. */
export function readPlace(typed: string, home: string): Place | null {
  if (typed === "here") return { kind: "here", home }
  if (/^https:\/\//i.test(typed)) {
    let url
    try { url = new URL(typed) } catch { return null }
    return url.username || url.password || !/^\/?$/.test(url.pathname) || url.search || url.hash ? null : { kind: "https", host: url.hostname, port: Number(url.port || 443) }
  }
  const [login = "", factory = "", more] = typed.split("/"), to = readLogin(login)
  return to && more === undefined && (factory === "" ? !typed.includes("/") : /^[a-z][a-z0-9-]{0,20}$/.test(factory)) ? { kind: "ssh", ...to, factory } : null
}

export const whereOf = (place: Place): string => (place.kind === "here" ? "here" : place.kind === "https" ? `https://${serverOf({ host: place.host, port: place.port === 443 ? null : place.port })}` : `${spelled(place)}${place.factory ? `/${place.factory}` : ""}`)
/** Two ways to write the same place. */
export const samePlace = (a: Place, b: Place): boolean => a.kind === b.kind && (a.kind === "here" ? a.home === (b as typeof a).home : whereOf(a) === whereOf(b))
