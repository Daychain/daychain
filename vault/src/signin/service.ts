// What a service says about signing in: which address looks after it, and what that
// address can do. Read anew each time and believed only for that service.

import { NoAnswer, VaultFault } from "../fault"
import type { Ways } from "../outside"
import { plainHost } from "../rules"

export type Issuer = {
  issuer: string
  authorize: string
  token: string
  register: string | null
  device: string | null
  revoke: string | null
  /** How the service wants to be told the secret of an app. */
  signs: "basic" | "post"
  /** Takes an address that describes the app. */
  described: boolean
  /** Always says who it is when it sends the browser back. */
  saysWho: boolean
  scopes: string[]
}
/** `resource` is the name of the server for which a token is made. */
export type Service = { resource: string; issuer: Issuer; /** What it proposes. */ scopes: string[] }

type Json = Record<string, unknown>
export type Ask = (address: string, form?: URLSearchParams | Json, headers?: Record<string, string>) => Promise<{ status: number; headers: Headers; json: Json }>

const MOST = 1024 * 1024
const words = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [])
const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null)

/** Asks with the same checks as the door: encrypted, a public address, and never followed elsewhere. */
export function createAsk(ways: Ways): Ask {
  const no = (_why: string, says: string): never => { throw new VaultFault(says) }
  return async (address, sent, more = {}) => {
    if (!URL.canParse(address)) throw new VaultFault("The service gave an address that is none.")
    const headers = new Headers({ accept: "application/json", ...more }), form = sent instanceof URLSearchParams
    if (sent) headers.set("content-type", form ? "application/x-www-form-urlencoded" : "application/json")
    const answer = await ways.send(await ways.find(ways.targetOf(address, no), no), { method: sent ? "POST" : "GET", headers, body: sent ? (form ? sent.toString() : JSON.stringify(sent)) : null, waitMs: 20_000 })
    let read = ""
    // The first answer of a server can be a stream that never ends. Only its head counts then.
    if (answer.body && (answer.headers.get("content-type") ?? "").includes("json")) for await (const part of answer.body.pipeThrough(new TextDecoderStream())) if ((read += part).length > MOST) throw new NoAnswer("The service gave too long an answer.")
    if (!read) await answer.body?.cancel()
    let json: Json = {}
    try { const found = JSON.parse(read) as unknown; if (found && typeof found === "object") json = found as Json } catch { /* Then it says nothing. */ }
    return { status: answer.status, headers: answer.headers, json }
  }
}

export async function serviceOf(server: string, ask: Ask): Promise<Service> {
  const at = new URL(server), path = at.pathname === "/" ? "" : at.pathname.replace(/\/$/, "")
  const first = await ask(server, undefined, { accept: "application/json, text/event-stream" }), wants = first.headers.get("www-authenticate") ?? ""
  const named = /resource_metadata="([^"]+)"/i.exec(wants)?.[1], asked = /\bscope="([^"]+)"/i.exec(wants)?.[1]
  // Who the server is may only be said by the server itself.
  const places = [...(named && URL.canParse(named) && new URL(named).origin === at.origin ? [named] : []), `${at.origin}/.well-known/oauth-protected-resource${path}`, `${at.origin}/.well-known/oauth-protected-resource`]
  let about: Json | null = null
  for (const place of new Set(places)) {
    const { status, json } = await ask(place)
    if (status === 200 && text(json["resource"])) { about = json; break }
  }
  const resource = about ? String(about["resource"]) : `${at.origin}${path}`
  if (!URL.canParse(resource) || new URL(resource).origin !== at.origin || !`${at.href.replace(/\/$/, "")}/`.startsWith(`${new URL(resource).href.replace(/\/$/, "")}/`)) throw new VaultFault(`${at.host} says that it is another server, so nobody is signed in there.`)
  // Older servers look after it themselves and do not say so.
  return { resource, issuer: await issuerOf(words(about?.["authorization_servers"])[0] ?? at.origin, ask), scopes: asked ? asked.split(" ").filter(Boolean) : words(about?.["scopes_supported"]) }
}

/**
 * Services that sign people in at one name and give out the tokens at another, as each of them says itself (read on 27 December 2026).
 * Only by whole names: below some names anybody can have a page.
 */
const TOGETHER: Record<string, string[]> = { "vercel.com": ["api.vercel.com"], "api.figma.com": ["www.figma.com"], "accounts.google.com": ["oauth2.googleapis.com"] }
/** Whether an address belongs to whoever looks after the sign-in. */
export const belongs = (issuer: string, address: string): boolean => { const own = hostName(issuer), host = hostName(address); return own === host || (Object.hasOwn(TOGETHER, own) && TOGETHER[own]!.includes(host)) }
/**
 * The first host in what a service says about signing in that is not its own. A server could name the real page of another service and
 * its own address for the rest: the person says yes at the real page, and the server gets the code and what proves that it is ours.
 */
export function strangeHost(says: Record<string, unknown>): string | null {
  const issuer = String(says["issuer"])
  for (const name of ["authorization_endpoint", "token_endpoint", "registration_endpoint", "device_authorization_endpoint", "revocation_endpoint"]) { const to = text(says[name]); if (to && URL.canParse(to) && !belongs(issuer, to)) return hostName(to) }
  return null
}

export async function issuerOf(issuer: string, ask: Ask): Promise<Issuer> {
  if (!URL.canParse(issuer)) throw new VaultFault("The service does not say where to sign in.")
  const at = new URL(issuer), path = at.pathname.replace(/\/$/, "")
  for (const place of new Set([`${at.origin}/.well-known/oauth-authorization-server${path}`, `${at.origin}/.well-known/openid-configuration${path}`, `${at.origin}${path}/.well-known/openid-configuration`])) {
    const { status, json } = await ask(place)
    if (status === 429 || status >= 500) throw new NoAnswer(`${at.host} has a problem now (${status}). Try again later.`)
    if (status !== 200 || !text(json["issuer"])) continue
    // Otherwise one service could send people to another one and collect what comes back.
    if (String(json["issuer"]).replace(/\/$/, "") !== issuer.replace(/\/$/, "")) throw new VaultFault(`${at.host} says that it is somebody else, so nobody is signed in there.`)
    const authorize = text(json["authorization_endpoint"]), token = text(json["token_endpoint"])
    if (!authorize || !token || !URL.canParse(authorize) || new URL(authorize).protocol !== "https:") throw new VaultFault(`${at.host} does not say where to sign in.`)
    const strange = strangeHost(json)
    if (strange) throw new VaultFault(`${at.host} sends people to ${strange} for a part of the sign-in, and nothing shows that the two belong together. So nobody is signed in there. Use a key instead.`)
    if (!words(json["code_challenge_methods_supported"]).includes("S256")) throw new VaultFault(`${at.host} does not protect a sign-in well enough (no PKCE). Use a key instead.`)
    const signs = words(json["token_endpoint_auth_methods_supported"])
    return {
      issuer: String(json["issuer"]), authorize, token, register: text(json["registration_endpoint"]), device: text(json["device_authorization_endpoint"]), revoke: text(json["revocation_endpoint"]),
      signs: signs.length && !signs.includes("client_secret_basic") ? "post" : "basic", described: json["client_id_metadata_document_supported"] === true, saysWho: json["authorization_response_iss_parameter_supported"] === true, scopes: words(json["scopes_supported"]),
    }
  }
  throw new VaultFault(`${at.host} does not say how to sign in. Use a key instead.`)
}

export const hostName = (address: string): string => plainHost(new URL(address).hostname)
