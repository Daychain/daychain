// Finds out how somebody signs in to a server that wants to know who asks: at
// which host, in which ways, and as what kind of client. It only reads public
// pages of that service. The signing in itself is the work of the vault.
// https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization

import type { ConnectorEntry, Result, Tried } from "../../contract"
import type { Client, NewSecret, SecretName, SignInStart, SignInWay } from "../../../vault/contract"
import { strangeHost } from "../../../vault/src/signin/service"
import { entryOf, titleOf } from "../catalogue"
import { readEntry } from "./entry"
import { atMost, plainSend, type Ways } from "./send"

export type FoundSignIn = NonNullable<Tried["signIn"]>
type Json = Record<string, unknown>
const SECONDS = 10, MOST_BYTES = 262_144
const DEVICE = "urn:ietf:params:oauth:grant-type:device_code"

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.length < 300).slice(0, 200) : [])
const part = (challenge: string | null, name: string): string | null => new RegExp(`(?:^|[\\s,])${name}\\s*=\\s*(?:"([^"]*)"|([^\\s,"]+))`, "i").exec(challenge ?? "")?.slice(1).find(Boolean) ?? null
const httpsUrl = (text: unknown): URL | null => { try { const url = new URL(String(text)); return url.protocol === "https:" && !url.username && !url.password ? url : null } catch { return null } }

/** Null when it says nothing about signing in: then it takes only a key. `challenge` is its "www-authenticate". */
export async function findSignIn(server: string, challenge: string | null, ways: Ways = {}): Promise<FoundSignIn | null> {
  const at = new URL(server), path = at.pathname === "/" ? "" : at.pathname.replace(/\/$/, "")
  const read = async (url: string): Promise<Json | null> => {
    try {
      const { hostname } = new URL(url), response = await plainSend([hostname], ways)(new Request(url, { headers: { accept: "application/json", "user-agent": "daychain" }, redirect: "manual", signal: AbortSignal.timeout(SECONDS * 1000) }))
      if (response.status !== 200) { void response.body?.cancel(); return null }
      const found: unknown = await atMost(response, MOST_BYTES, () => new Error("too much")).json()
      return typeof found === "object" && found !== null && !Array.isArray(found) ? found as Json : null
    } catch { return null }
  }
  const first = async (urls: string[], fits: (found: Json) => boolean): Promise<Json | null> => { for (const url of new Set(urls)) { const found = await read(url); if (found && fits(found)) return found } return null }

  // It may only speak about itself: a page elsewhere, or about another server, could send a person to sign in at the wrong place.
  const named = httpsUrl(part(challenge, "resource_metadata"))
  const about = await first([...(named && named.hostname === at.hostname ? [named.href] : []), `${at.origin}/.well-known/oauth-protected-resource${path}`, `${at.origin}/.well-known/oauth-protected-resource`], found => {
    const resource = httpsUrl(found["resource"])
    return resource !== null && resource.origin === at.origin && `${at.pathname}/`.startsWith(resource.pathname.replace(/\/?$/, "/")) && texts(found["authorization_servers"]).length > 0
  })
  // Older servers sign people in themselves and have no such page.
  const issuers = about ? texts(about["authorization_servers"]).slice(0, 3) : [at.origin]
  for (const issuer of issuers) {
    const url = httpsUrl(issuer)
    if (!url) continue
    const own = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "")
    const found = await first([`${url.origin}/.well-known/oauth-authorization-server${own}`, `${url.origin}/.well-known/openid-configuration${own}`, `${url.origin}${own}/.well-known/openid-configuration`], item => typeof item["issuer"] === "string" && item["issuer"].replace(/\/$/, "") === issuer.replace(/\/$/, ""))
    const open = httpsUrl(found?.["authorization_endpoint"]), device = httpsUrl(found?.["device_authorization_endpoint"])
    // The same rule as in the vault, which would not begin it. So nobody is asked to try.
    if (!found || !open || strangeHost(found) !== null || !httpsUrl(found["token_endpoint"]) || !texts(found["code_challenge_methods_supported"]).includes("S256")) continue
    const codes = device !== null && texts(found["grant_types_supported"]).includes(DEVICE)
    return {
      at: open.hostname, ways: ["browser", "paste", ...(codes ? ["code" as const] : [])],
      clients: [...(httpsUrl(found["registration_endpoint"]) ? ["registered" as const] : []), ...(found["client_id_metadata_document_supported"] === true ? ["described" as const] : []), "own"],
      scopes: part(challenge, "scope")?.split(" ").filter(Boolean).slice(0, 100) ?? texts(about?.["scopes_supported"]),
    }
  }
  return about ? { at: null, ways: [], clients: [], scopes: [] } : null
}

/** Where a person signs in decides who they are to the service, so the choice is theirs. What is the same for everybody is filled in here. */
export function signInFor(draft: { name: string; entry: ConnectorEntry }, tried: Tried, choose: { way: SignInWay; by: `person:${string}`; owner: NewSecret["owner"]; secret?: SecretName }): Result<SignInStart> {
  const no = (what: string, fix: string): Result<SignInStart> => ({ ok: false, problems: [{ level: "error", file: null, line: null, what, fix, spec: null }] })
  const { connector } = readEntry(draft.name, draft.entry), found = tried.signIn
  if (!connector?.url) return no("this connector has no address", "Write its address first.")
  if (!found?.ways.includes(choose.way)) return no(found?.ways.length ? `${draft.name} does not offer this way to sign in` : `${draft.name} does not offer signing in`, found?.ways.length ? `It offers: ${found.ways.join(", ")}.` : "It takes a key. Put one in the vault, and its name in the connector.")
  const entry = entryOf(connector), wanted = entry?.signIn.kind === "sign_in" ? entry.signIn : null, name = choose.secret ?? connector.key?.secret ?? draft.name.toUpperCase().replaceAll(/[^A-Z0-9]+/g, "_").replace(/^(?=\d)/, "_")
  const kind = (wanted?.clients ?? found.clients).find(item => found.clients.includes(item)) ?? "own"
  const client: Client | null = kind === "registered" ? { kind } : kind === "own" ? { kind, secret: `${name}_APP` } : null
  return { ok: true, value: { secret: { name, owner: choose.owner, purpose: `Signed in to ${titleOf(connector, draft.name)}`, factories: null }, server: connector.url, way: choose.way, client, scopes: wanted?.scopes ?? null, by: choose.by } }
}
