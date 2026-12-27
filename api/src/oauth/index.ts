// Signing in from somewhere else, without copying a key. A client that knows only the address of the agents' door finds everything else here:
// OAuth 2.1 as the Model Context Protocol asks for it, version 2026-07-28 and the ones before.
//
//   GET  /.well-known/oauth-protected-resource[/mcp]   where one signs in for the door (RFC 9728)
//   GET  /.well-known/oauth-authorization-server       how (RFC 8414)
//   GET  /oauth/authorize                              the person's page: who is there, what is asked, yes or no
//   POST /oauth/token                                  a code, a sign-in to renew, or a workflow's token for a sign-in of an hour
//   POST /oauth/register                               for clients that have no description at an address of their own (RFC 7591)
//   POST /oauth/revoke                                 ends a sign-in (RFC 7009)
//
// The factory is both sides of it: what it hands out counts at its own door and nowhere else.

import { SETS, type Inside, type MakePart, type Part, type Peer, type ShortSignIn } from "../../contract"
import { letInPage, messagePage } from "../pages/page"
import { reach as reachOutside, type Reach } from "../webhooks"
import { backFits, createClients } from "./clients"
import { backTo, flowsOf } from "./flows"
import { createWorkflows } from "./github"
import { addressOf, isHere, limiter } from "./where"

const EXCHANGE = "urn:ietf:params:oauth:grant-type:token-exchange", JWT = "urn:ietf:params:oauth:token-type:jwt", ID_TOKEN = "urn:ietf:params:oauth:token-type:id_token"
const scopes = Object.keys(SETS) as (keyof typeof SETS)[]
const json = (status: number, body: unknown, more: Record<string, string> = {}): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...more } })
const no = (error: string, says: string, status = 400): Response => json(status, { error, error_description: says })
/** Everybody may read these two, also a page of somebody else: they say nothing that the address itself does not say. */
const open = (body: unknown): Response => json(200, body, { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" })

export function makeOauth(inside: Inside, o: { reach?: Reach } = {}): Part {
  const now = (): number => inside.now(), reach = o.reach ?? reachOutside, clients = createClients({ reach, now }), workflows = createWorkflows({ reach, now }), flows = flowsOf(inside)
  const begins = limiter(20, now), exchanges = limiter(60, now)
  const doors = (request: Request): string[] => [addressOf(inside, request), ...inside.addresses().filter(address => URL.canParse(address)).map(address => new URL(address).origin)].map(address => `${address}/mcp`)
  /** The door that is meant, in the one form we use. Null: another one. */
  const door = (request: Request, said: string | null): string | null => { const [own, ...others] = doors(request) as [string, ...string[]]; return said === null ? own : [own, ...others].find(one => one === said.replace(/\/$/, "")) ?? null }

  async function authorize(request: Request, peer: Peer): Promise<Response> {
    const asked = new URL(request.url).searchParams, one = (name: string): string | null => (asked.getAll(name).length === 1 ? asked.get(name) : null), address = addressOf(inside, request)
    // A passkey belongs to a name and not to a number.
    if (["127.0.0.1", "[::1]"].includes(new URL(address).hostname)) return new Response(null, { status: 302, headers: { location: `${address.replace(/\/\/(127\.0\.0\.1|\[::1\])/, "//localhost")}/oauth/authorize${new URL(request.url).search}`, "cache-control": "no-store" } })
    if (!begins(peer)) return messagePage(429, "Too many tries", "Wait a minute, then begin again in the program.")
    // As long as it is not certain who is asking and where the answer goes, nobody is sent anywhere.
    const id = one("client_id"), back = one("redirect_uri"), client = id === null ? { wrong: "The program did not say who it is." } : await clients.of(id)
    if ("wrong" in client) return messagePage(400, "This program cannot be let in", client.wrong)
    if (back === null || !backFits(client, back)) return messagePage(400, "This program cannot be let in", "The address it wants to go back to is not one of its own.")
    const state = one("state"), refuse = (error: string, says: string): Response => new Response(null, { status: 302, headers: { location: backTo({ back, state, address }, { error, error_description: says }), "cache-control": "no-store", "referrer-policy": "no-referrer" } })
    if (one("response_type") !== "code") return refuse("unsupported_response_type", "Only response_type=code is known.")
    const challenge = one("code_challenge")
    if (one("code_challenge_method") !== "S256" || !challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return refuse("invalid_request", "PKCE with S256 is needed.")
    const resource = asked.getAll("resource").length > 1 ? null : door(request, asked.get("resource"))
    if (!resource) return refuse("invalid_target", `The resource has to be ${doors(request)[0]}.`)
    const wanted = (one("scope") ?? "").split(" ").filter(Boolean), known = scopes.filter(scope => wanted.includes(scope))
    // Words that nobody knows here are left out, as RFC 6749 allows. The answer says what was given.
    if (wanted.length && !known.length && !wanted.every(scope => ["offline_access", "openid"].includes(scope))) return refuse("invalid_scope", `Known: ${scopes.join(", ")}.`)
    return letInPage(flows.begin({ client, back, state, challenge, resource, address, scope: known.at(-1) ?? "work" }))
  }

  const given = (it: ShortSignIn, scope?: string): Response => json(200, { access_token: it.access, token_type: "Bearer", expires_in: Math.max(1, Math.floor((it.ends - now()) / 1_000)), ...(it.renew ? { refresh_token: it.renew } : {}), ...(scope ? { scope } : {}) })
  async function token(request: Request, form: URLSearchParams): Promise<Response> {
    const one = (name: string): string | null => (form.getAll(name).length === 1 ? form.get(name) : null), client = one("client_id") ?? "", resource = door(request, form.get("resource"))
    if (request.headers.has("authorization")) return json(401, { error: "invalid_client", error_description: "Programs have no secret here. Send client_id in the form." }, { "www-authenticate": "Basic realm=\"daychain\"" })
    if (!resource) return no("invalid_target", `The resource has to be ${doors(request)[0]}.`)
    switch (one("grant_type")) {
      case "authorization_code": {
        const it = flows.codes.use({ code: one("code") ?? "", client, back: one("redirect_uri") ?? "", verifier: one("code_verifier") ?? "", resource: form.has("resource") ? resource : null })
        return "wrong" in it ? no("invalid_grant", it.wrong) : given(it, it.scope)
      }
      case "refresh_token": {
        const it = inside.signIns.renew(one("refresh_token") ?? "", client)
        return it ? given(it) : no("invalid_grant", "This sign-in cannot be renewed. Sign in again.")
      }
      case EXCHANGE: {
        if (![JWT, ID_TOKEN].includes(one("subject_token_type") ?? "")) return no("invalid_request", `subject_token_type has to be ${JWT}.`)
        const flow = await workflows.of(one("subject_token") ?? "", doors(request))
        if ("wrong" in flow) return no("invalid_grant", flow.wrong)
        const program = inside.signIns.trusted(flow)
        if (!program) return no("invalid_grant", `No owner let ${flow.workflow} of ${flow.repository} in${flow.branch ? ` from the branch ${flow.branch}` : ""}. programs.create with \`trusts\` does that.`)
        return given(inside.signIns.give(program.id, { client: `github:${flow.repository}/${flow.workflow}`, resource, renew: false }))
      }
      default: return no("unsupported_grant_type", "Known: authorization_code, refresh_token and the exchange of a workflow's token.")
    }
  }

  async function fetch(request: Request, peer: Peer): Promise<Response | null> {
    const { pathname } = new URL(request.url), address = addressOf(inside, request)
    if (pathname === "/.well-known/oauth-protected-resource" || pathname === "/.well-known/oauth-protected-resource/mcp") {
      if (request.method !== "GET") return json(405, null, { allow: "GET" })
      // Only what the daily work needs. Codex asks for everything that stands here, and nobody should be asked for more than that without a reason.
      return open({ resource: `${address}/mcp`, authorization_servers: [address], scopes_supported: ["work"], bearer_methods_supported: ["header"], resource_name: "Daychain" })
    }
    if (pathname === "/.well-known/oauth-authorization-server") {
      if (request.method !== "GET") return json(405, null, { allow: "GET" })
      return open({
        issuer: address, authorization_endpoint: `${address}/oauth/authorize`, token_endpoint: `${address}/oauth/token`, registration_endpoint: `${address}/oauth/register`, revocation_endpoint: `${address}/oauth/revoke`,
        response_types_supported: ["code"], response_modes_supported: ["query"], grant_types_supported: ["authorization_code", "refresh_token", EXCHANGE], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], revocation_endpoint_auth_methods_supported: ["none"],
        scopes_supported: scopes, client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
      })
    }
    if (!pathname.startsWith("/oauth/")) return null
    // What goes back and forth here is worth a sign-in. Outside of this computer it needs a line that nobody can read.
    if (!address.startsWith("https:") && !isHere(new URL(address).hostname)) return messagePage(400, "This needs https", "The factory can be signed in to from outside only over https.")
    if (pathname === "/oauth/authorize") return request.method === "GET" ? authorize(request, peer) : json(405, null, { allow: "GET" })
    if (!["/oauth/token", "/oauth/register", "/oauth/revoke"].includes(pathname)) return json(404, { error: "not_found" })
    if (request.method !== "POST") return json(405, null, { allow: "POST" })
    if (!exchanges(peer)) return json(429, { error: "slow_down", error_description: "Too many tries. Wait a minute." }, { "retry-after": "60" })
    if (Number(request.headers.get("content-length") ?? 0) > 20_000) return no("invalid_request", "That is too long.", 413)
    const text = await request.text(), type = request.headers.get("content-type") ?? ""
    if (text.length > 20_000) return no("invalid_request", "That is too long.", 413)
    if (pathname === "/oauth/register") {
      let said: unknown
      try { said = JSON.parse(text) } catch { return no("invalid_client_metadata", "This is no JSON.") }
      const client = clients.register(said)
      if ("wrong" in client) return no(/address/.test(client.wrong) ? "invalid_redirect_uri" : "invalid_client_metadata", client.wrong)
      return json(201, { client_id: client.id, client_name: client.name, redirect_uris: client.backs, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: "work" })
    }
    if (!type.startsWith("application/x-www-form-urlencoded")) return no("invalid_request", "Send it as a form.")
    const form = new URLSearchParams(text)
    if (pathname === "/oauth/token") return token(request, form)
    // Also for one that nobody knows, as RFC 7009 asks: whoever guesses learns nothing.
    if (form.get("token")) inside.signIns.end(form.get("token")!)
    return json(200, {})
  }
  return { fetch, close() {} }
}
/** With the road outside that the service has, when it gives one: it writes down what left, and tests put their own in its place. */
export const oauthPart: MakePart = (inside: Inside & { reach?: Reach }) => makeOauth(inside, inside.reach ? { reach: inside.reach } : {})
