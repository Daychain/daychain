// Signing in to a service. All of it happens in the vault, so a token is never
// anywhere else. OAuth 2.1 with PKCE, in three ways: a browser on this machine, a
// short code, or by pasting back the address at which the browser ended.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import type { Client, Id, Kept, Millis, NewSecret, Principal, SignIn, SignIns, SignInStart } from "../../contract"
import { NoAnswer, RefusedError, VaultFault } from "../fault"
import type { Ways } from "../outside"
import { type Entry, fitsHeader, servesFactory } from "../rules"
import { type Ask, belongs, createAsk, hostName, type Issuer, issuerOf, type Service, serviceOf } from "./service"

/** An app that somebody makes at a service has to name one address to come back to, so the port is always the same. */
export const COME_BACK = 47_831
export const comeBackTo = (port = COME_BACK): string => `http://127.0.0.1:${port}/callback`
const OPEN_MS = 10 * 60_000, EARLY_MS = 60_000
const DEVICE = "urn:ietf:params:oauth:grant-type:device_code"

type Known = { id: string; secret: string | null; kind: Client["kind"] }
type Flow = { shown: SignIn; start: SignInStart; service: Service; client: Known; back: string; state: string; proof: string; stop(): void }

export type SignInParts = {
  ways: Ways
  now(): Millis
  /** The secrets that are there, to find an app of the owner's own. */
  entries(): readonly Entry[]
  /** Puts what came back into the file, as a new secret or in place of the old one. */
  keep(secret: Omit<NewSecret, "place" | "kind">, kept: Kept, by: Principal, what: "signed_in" | "renewed"): Promise<void>
  /** Takes the tokens out and leaves the name. */
  empty(id: Id, by: Principal): Promise<void>
}

const same = (a: string, b: string): boolean => { const [x, y] = [a, b].map(text => createHash("sha256").update(text).digest()); return timingSafeEqual(x!, y!) }
const random = (): string => randomBytes(32).toString("base64url")
/** The value of an app of one's own: its name on the first line, its secret on the second. */
export const clientOf = (value: string): { id: string; secret: string } => { const [id = "", secret = ""] = value.split(/\r?\n/); return { id: id.trim(), secret: secret.trim() } }

export function createSignIns({ ways, now, entries, keep, empty }: SignInParts): SignIns & { token(id: Id, refused?: string): Promise<string>; close(): void } {
  const ask: Ask = createAsk(ways), flows = new Map<Id, Flow>(), renewing = new Map<Id, Promise<string>>()

  /** An app is used for a sign-in only when every factory that gets the sign-in may use the app too, and that of a person only by them. */
  function mayUse(app: Entry, { owner, factories }: SignInStart["secret"]): boolean {
    if (app.owner.kind === "person") return owner.kind === "person" && owner.person === app.owner.person
    if (app.owner.kind === "project" && !(owner.kind === "project" && owner.project === app.owner.project)) return false
    const wanted = "factory" in owner ? [owner.factory] : factories ?? []
    return wanted.length > 0 && wanted.every(factory => servesFactory(app, factory))
  }
  /** The secret of an app goes only where whoever typed it in allowed it. */
  function ownApp(entry: Entry | undefined, issuer: Issuer): Known {
    if (!entry?.value || entry.kind !== "client") throw new VaultFault("There is no app of your own with that name in the vault.")
    const host = hostName(issuer.token)
    if (!entry.hosts.includes(host)) throw new VaultFault(`${entry.name} may not be sent to ${host}. If that is where this service signs people in, add ${host} to its hosts.`)
    const { id, secret } = clientOf(entry.value)
    return { id, secret, kind: "own" }
  }

  async function clientFor(start: SignInStart, issuer: Issuer, back: string): Promise<Known> {
    const { client } = start, host = hostName(issuer.token)
    if (client?.kind === "own") return ownApp(entries().find(entry => entry.name === client.secret && entry.kind === "client" && mayUse(entry, start.secret)), issuer)
    if (client?.kind === "described") {
      if (!issuer.described) throw new VaultFault(`${hostName(issuer.issuer)} does not take an address that describes Daychain.`)
      return { id: client.url, secret: null, kind: "described" }
    }
    const mine = client ? undefined : entries().find(entry => entry.kind === "client" && entry.hosts.includes(host) && mayUse(entry, start.secret))
    if (mine) return ownApp(mine, issuer)
    if (!issuer.register) throw new VaultFault(`${hostName(issuer.issuer)} wants an app of your own. Make one there that comes back to ${comeBackTo()}, and put its name and secret into the vault as a client.`)
    const { status, json } = await ask(issuer.register, { client_name: "Daychain", redirect_uris: [back], grant_types: ["authorization_code", "refresh_token", ...(start.way === "code" ? [DEVICE] : [])], response_types: ["code"], token_endpoint_auth_method: "none", application_type: "native" })
    if (status >= 300 || typeof json["client_id"] !== "string") throw new VaultFault(`${hostName(issuer.issuer)} did not accept Daychain by itself. Make an app of your own there, or use a key.`)
    return { id: json["client_id"], secret: typeof json["client_secret"] === "string" ? json["client_secret"] : null, kind: "registered" }
  }

  /** Every question to the address that gives tokens. */
  function askToken(issuer: Issuer, client: Known, fields: Record<string, string>, to = issuer.token): ReturnType<Ask> {
    const form = new URLSearchParams(fields), coded = (text: string): string => new URLSearchParams({ x: text }).toString().slice(2)
    if (client.secret !== null && issuer.signs === "basic") return ask(to, form, { authorization: `Basic ${Buffer.from(`${coded(client.id)}:${coded(client.secret)}`).toString("base64")}` })
    form.set("client_id", client.id)
    if (client.secret !== null) form.set("client_secret", client.secret)
    return ask(to, form)
  }

  function keptFrom(json: Record<string, unknown>, before: Pick<Kept, "issuer" | "resource" | "client" | "refresh" | "scopes">): Kept {
    const access = json["access_token"], refresh = json["refresh_token"], lasts = Number(json["expires_in"])
    if (typeof access !== "string" || access.length < 8 || !fitsHeader(access) || String(json["token_type"] ?? "bearer").toLowerCase() !== "bearer") throw new VaultFault("The service gave something that is not a sign-in Daychain can use.")
    return { ...before, access, refresh: typeof refresh === "string" && refresh ? refresh : before.refresh, scopes: typeof json["scope"] === "string" ? json["scope"].split(" ").filter(Boolean) : before.scopes, endsAt: Number.isFinite(lasts) && lasts > 0 ? now() + lasts * 1000 : null }
  }

  const end = (flow: Flow, state: SignIn["state"], says: string): SignIn => {
    flow.stop()
    Object.assign(flow.shown, { state, says })
    return { ...flow.shown }
  }
  const store = async (flow: Flow, json: Record<string, unknown>): Promise<void> => {
    const { start, service, client } = flow
    // The secret of one's own app stays where it is and is looked up again, so a new one counts everywhere.
    await keep({ ...start.secret, hosts: [hostName(start.server)], endsAt: null }, keptFrom(json, { issuer: service.issuer.issuer, resource: service.resource, client: { ...client, secret: client.kind === "own" ? null : client.secret }, refresh: null, scopes: flow.shown.scopes }), start.by, "signed_in")
  }

  /** The browser came back. Whatever is not exactly the answer to our own question ends it. */
  async function came(flow: Flow, address: URL): Promise<SignIn> {
    if (flow.shown.state !== "waiting") return { ...flow.shown }
    const said = address.searchParams, issuer = flow.service.issuer, host = flow.shown.host
    if (!same(said.get("state") ?? "", flow.state)) throw new VaultFault("This address belongs to another sign-in. Copy the one from the window that you have just used.")
    if (now() > flow.shown.until) return end(flow, "failed", "It took longer than ten minutes. Start again.")
    // From here on the answer is used up, whatever comes of it.
    flow.state = random()
    if (said.has("iss") ? said.get("iss") !== issuer.issuer : issuer.saysWho) return end(flow, "failed", `The answer did not come from ${host}. Nothing was kept. Start again, and look at the name of the page.`)
    if (said.has("error") || !said.get("code")) return end(flow, "failed", said.get("error") === "access_denied" ? "You said no there. Nothing was kept." : `${host} did not sign you in. Start again.`)
    try {
      const { status, json } = await askToken(issuer, flow.client, { grant_type: "authorization_code", code: said.get("code")!, redirect_uri: flow.back, code_verifier: flow.proof, resource: flow.service.resource })
      if (status !== 200) return end(flow, "failed", `${host} did not accept the answer of your browser. Start again.`)
      await store(flow, json)
      return end(flow, "done", "You are signed in. Daychain keeps the sign-in in the vault.")
    } catch (error) { return end(flow, "failed", error instanceof VaultFault || error instanceof NoAnswer ? error.message : "The sign-in could not be kept. Start again.") }
  }

  /** Waits on a port of this machine that nobody else can reach, for one answer. */
  function listen(answer: (address: URL) => Promise<string>, port: number): { port: number; stop(): void } {
    const page = (says: string): Response => new Response(`<!doctype html><meta charset="utf-8"><title>Daychain</title><p style="font:16px system-ui;margin:4rem auto;max-width:30rem">${says.replace(/[&<>"]/g, letter => `&#${letter.charCodeAt(0)};`)}</p>`, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" } })
    const server = Bun.serve({
      hostname: "127.0.0.1", port, development: false,
      async fetch(request) {
        const address = new URL(request.url)
        if (request.method !== "GET" || address.pathname !== "/callback") return new Response("Not here.", { status: 404 })
        return page(await answer(address))
      },
      error: () => page("Something went wrong. Go back to Daychain."),
    })
    return { port: server.port!, stop: () => void server.stop() }
  }

  async function begin(start: SignInStart): Promise<SignIn> {
    const service = await serviceOf(start.server, ask), { issuer } = service, id = `sig_${randomBytes(9).toString("base64url")}`
    if (start.way === "code" && !issuer.device) throw new VaultFault(`${hostName(issuer.issuer)} has no sign-in with a short code. Choose the one with a browser, or paste the address back.`)
    const scopes = start.scopes ?? [...new Set([...service.scopes, ...(issuer.scopes.includes("offline_access") ? ["offline_access"] : [])])]
    const flow: Flow = {
      start, service, state: random(), proof: random(), back: comeBackTo(), client: { id: "", secret: null, kind: "registered" }, stop() {},
      shown: { id, secret: start.secret.name, state: "waiting", open: "", host: hostName(issuer.authorize), code: null, scopes, until: now() + OPEN_MS, says: "" },
    }
    const { shown } = flow
    if (start.way === "browser") {
      const answer = async (address: URL): Promise<string> => { try { return `${(await came(flow, address)).says} You can close this window.` } catch (error) { return (error as Error).message } }
      let door: { port: number; stop(): void }
      try { door = listen(answer, COME_BACK) } catch { door = listen(answer, 0) }
      flow.back = comeBackTo(door.port)
      const late = setTimeout(() => { if (shown.state === "waiting") end(flow, "failed", "It took longer than ten minutes. Start again.") }, OPEN_MS)
      // The page that says how it went still has to get out.
      flow.stop = () => { clearTimeout(late); setTimeout(door.stop, 200) }
    }
    try {
      flow.client = await clientFor(start, issuer, flow.back)
      if (start.way === "code") await askForCode(flow)
      else {
        const to = new URL(issuer.authorize), fields = { response_type: "code", client_id: flow.client.id, redirect_uri: flow.back, state: flow.state, code_challenge: createHash("sha256").update(flow.proof).digest("base64url"), code_challenge_method: "S256", resource: service.resource, ...(scopes.length ? { scope: scopes.join(" ") } : {}) }
        for (const [name, value] of Object.entries(fields)) to.searchParams.set(name, value)
        shown.open = to.href
        const only = `Say yes only when the page asks about ${hostName(start.server)} or whoever runs it.`
        shown.says = start.way === "browser" ? `Sign in at ${shown.host} in the browser that opens. ${only}` : `Open the address on any device and sign in at ${shown.host}. ${only} The browser then ends at a page that does not open. Copy its whole address and paste it here.`
      }
    } catch (error) {
      flow.stop()
      throw error
    }
    flows.set(id, flow)
    return { ...shown }
  }

  async function askForCode(flow: Flow): Promise<void> {
    const { service: { issuer, resource }, client, shown } = flow
    const { status, json } = await askToken(issuer, client, { resource, ...(shown.scopes.length ? { scope: shown.scopes.join(" ") } : {}) }, issuer.device!)
    const secret = json["device_code"], code = json["user_code"], open = json["verification_uri"]
    if (status !== 200 || typeof secret !== "string" || typeof code !== "string" || typeof open !== "string" || !URL.canParse(open) || new URL(open).protocol !== "https:") throw new VaultFault(`${shown.host} gave no code. Choose another way.`)
    // It could have asked another service for this code, and would get what the person says yes to there.
    if (!belongs(issuer.issuer, open)) throw new VaultFault(`${hostName(issuer.issuer)} sends people to ${hostName(open)} for the code, and nothing shows that the two belong together. Choose another way.`)
    Object.assign(shown, { code, open, host: hostName(open), until: now() + Math.min(Number(json["expires_in"]) || 600, 1800) * 1000, says: `Open the address on any device and type in the code ${code}.` })
    let wait = Math.max(Number(json["interval"]) || 5, 1) * 1000, timer: Timer
    const look = async (): Promise<void> => {
      if (shown.state !== "waiting") return
      if (now() > shown.until) return void end(flow, "failed", "The code is no longer valid. Start again.")
      try {
        const answer = await askToken(issuer, client, { grant_type: DEVICE, device_code: secret, resource }), why = answer.json["error"]
        if (shown.state !== "waiting") return
        if (answer.status === 200) { await store(flow, answer.json); return void end(flow, "done", "You are signed in. Daychain keeps the sign-in in the vault.") }
        if (why === "slow_down") wait += 5000
        else if (why !== "authorization_pending") return void end(flow, "failed", why === "access_denied" ? "You said no there. Nothing was kept." : "The code is no longer valid. Start again.")
      } catch (error) { if (!(error instanceof NoAnswer)) return void end(flow, "failed", error instanceof VaultFault ? error.message : "The sign-in could not be kept. Start again.") }
      timer = setTimeout(look, wait)
    }
    timer = setTimeout(look, wait)
    flow.stop = () => clearTimeout(timer)
  }

  const again = (entry: Entry): never => { throw new RefusedError("sign_in_again", entry.name, `${entry.signIn ? hostName(entry.signIn.issuer) : "The service"} no longer takes this sign-in. Sign in again.`) }

  async function renew(entry: Entry): Promise<string> {
    const kept = entry.signIn!
    if (!kept.refresh) return again(entry)
    // What it says about itself could be wrong for a while. The sign-in is still good then, so it is not thrown away.
    const issuer = await issuerOf(kept.issuer, ask).catch((error: Error) => { throw new NoAnswer(`The sign-in for ${entry.name} could not be renewed. ${error.message}`) })
    const client: Known = kept.client.kind === "own" ? ownApp(entries().find(item => item.kind === "client" && item.value !== null && clientOf(item.value).id === kept.client.id && mayUse(item, entry)), issuer) : kept.client
    const { status, json } = await askToken(issuer, client, { grant_type: "refresh_token", refresh_token: kept.refresh, resource: kept.resource })
    if (status === 400 && json["error"] === "invalid_grant") { await empty(entry.id, "service:vault"); return again(entry) }
    if (status !== 200) throw new NoAnswer(`${hostName(kept.issuer)} could not renew the sign-in now.`)
    const next = keptFrom(json, kept)
    await keep(entry, next, "service:vault", "renewed")
    return next.access
  }

  return {
    begin,
    async finish(id, address) {
      const flow = flows.get(id)
      if (!flow) throw new VaultFault("This sign-in is not open any more. Start again.")
      const text = address.trim()
      if (!URL.canParse(text) || new URL(text).pathname !== "/callback") throw new VaultFault(`Paste the whole address at which the browser ended. It begins with ${flow.back}`)
      return came(flow, new URL(text))
    },
    look(id) { const flow = flows.get(id); return flow ? { ...flow.shown } : null },
    cancel(id) { const flow = flows.get(id); if (flow?.shown.state === "waiting") end(flow, "cancelled", "Stopped. Nothing was kept.") },
    async signOut(secret, by) {
      const entry = entries().find(item => item.id === secret), kept = entry?.signIn
      if (!entry || !kept) throw new VaultFault("This is not a sign-in.")
      // Gone here first. Whether the service hears of it does not depend on us.
      await empty(entry.id, by)
      try {
        const issuer = await issuerOf(kept.issuer, ask), client = kept.client.kind === "own" ? ownApp(entries().find(item => item.kind === "client" && item.value !== null && clientOf(item.value).id === kept.client.id && mayUse(item, entry)), issuer) : kept.client
        for (const [kind, token] of [["refresh_token", kept.refresh], ["access_token", kept.access]] as const) if (issuer.revoke && token) await askToken(issuer, client, { token, token_type_hint: kind }, issuer.revoke)
      } catch { /* It ends by itself there, or on the page of the service. */ }
    },
    /** The token to send now. Renewed a minute early, or at once when the service has just refused this one. */
    async token(id, refused) {
      // Looked up now and not before: somebody else may have renewed it, and then the old one is worth nothing.
      const entry = entries().find(item => item.id === id), kept = entry?.signIn
      if (!entry || !kept) throw new VaultFault("This is not a sign-in.")
      if (!kept.access) return again(entry)
      if (kept.access !== refused && (kept.endsAt === null || kept.endsAt - EARLY_MS > now())) return kept.access
      const under = renewing.get(entry.id) ?? renew(entry).finally(() => renewing.delete(entry.id))
      renewing.set(entry.id, under)
      return under
    },
    close() { for (const flow of flows.values()) flow.stop(); flows.clear() },
  }
}
