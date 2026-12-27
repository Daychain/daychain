import { afterEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { SignIn, SignInStart } from "../contract"
import { type Got, person, refusal, secret, type Service, stage, type Stage, use, asking } from "./stage"

let s: Stage
afterEach(() => s?.end())
const SERVER = "mcp.notes.example", LOGIN = "login.notes.example", OTHER = "login.evil.example"

/** A service that is strict about everything that OAuth 2.1 asks for, and that writes down what it gave. */
function notes(more: { about?: object; login?: object; lasts?: number; refresh?: boolean; own?: { id: string; secret: string } } = {}) {
  const codes = new Map<string, URLSearchParams>(), live = new Set<string>(), refreshes = new Set<string>(), gave: string[] = [], devices = { asked: 0, yes: false }
  let number = 0
  const token = (): Response => {
    const access = `made-up-access-${++number}`, refresh = `made-up-refresh-${number}`
    live.add(access)
    refreshes.add(refresh)
    gave.push(access, refresh)
    return Response.json({ access_token: access, token_type: "Bearer", expires_in: more.lasts ?? 3600, ...(more.refresh === false ? {} : { refresh_token: refresh }), scope: "notes.read" })
  }
  const no = (error: string, status = 400): Response => Response.json({ error }, { status })
  const server: Service = got => {
    if (got.path === "/.well-known/oauth-protected-resource/mcp") return Response.json({ resource: `https://${SERVER}/mcp`, authorization_servers: [`https://${LOGIN}`], scopes_supported: ["notes.read"], ...more.about })
    if (got.path !== "/mcp") return new Response(null, { status: 404 })
    return live.has(got.headers["authorization"]?.slice(7) ?? "") ? new Response("your notes") : new Response(null, { status: 401, headers: { "www-authenticate": `Bearer resource_metadata="https://${SERVER}/.well-known/oauth-protected-resource/mcp"` } })
  }
  const login: Service = got => {
    const sent = new URLSearchParams(got.body)
    if (got.path === "/.well-known/oauth-authorization-server") return Response.json({ issuer: `https://${LOGIN}`, authorization_endpoint: `https://${LOGIN}/authorize`, token_endpoint: `https://${LOGIN}/token`, registration_endpoint: `https://${LOGIN}/register`, revocation_endpoint: `https://${LOGIN}/revoke`, device_authorization_endpoint: `https://${LOGIN}/device`, code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true, scopes_supported: ["notes.read", "offline_access"], ...more.login })
    if (got.path === "/register") return Response.json({ client_id: "daychain-made-up", redirect_uris: (JSON.parse(got.body) as { redirect_uris: string[] }).redirect_uris }, { status: 201 })
    if (more.own ? got.headers["authorization"] !== `Basic ${Buffer.from(`${more.own.id}:${more.own.secret}`).toString("base64")}` : sent.get("client_id") !== "daychain-made-up") return no("invalid_client", 401)
    if (got.path === "/revoke") { live.delete(sent.get("token")!); refreshes.delete(sent.get("token")!); return new Response(null) }
    if (sent.get("resource") !== `https://${SERVER}/mcp`) return no("invalid_target")
    if (got.path === "/device") return Response.json({ device_code: "made-up-device-code", user_code: "WDJB-MJHT", verification_uri: `https://${LOGIN}/code`, expires_in: 900, interval: 1 })
    if (got.path !== "/token") return new Response(null, { status: 404 })
    if (sent.get("grant_type") === "refresh_token") return refreshes.delete(sent.get("refresh_token")!) ? token() : no("invalid_grant")
    if (sent.get("grant_type")?.endsWith("device_code")) { devices.asked++; return devices.yes ? token() : no("authorization_pending") }
    const asked = codes.get(sent.get("code")!)
    codes.delete(sent.get("code")!)
    if (!asked || asked.get("redirect_uri") !== sent.get("redirect_uri") || asked.get("code_challenge") !== createHash("sha256").update(sent.get("code_verifier") ?? "").digest("base64url")) return no("invalid_grant")
    return token()
  }
  /** The person says yes in a browser. Gives the address to which the browser is sent back. */
  const yes = (open: string, change: (back: URL) => void = () => {}): string => {
    const asked = new URL(open).searchParams, back = new URL(asked.get("redirect_uri")!), code = `code-${codes.size + 1}-${Math.random()}`
    codes.set(code, asked)
    for (const [name, value] of Object.entries({ code, state: asked.get("state")!, iss: `https://${LOGIN}` })) back.searchParams.set(name, value)
    change(back)
    return back.href
  }
  return { services: { [SERVER]: server, [LOGIN]: login }, yes, live, refreshes, gave, devices }
}
const start = (more: Partial<SignInStart> = {}): SignInStart => ({ secret: { name: "NOTES", owner: { kind: "factory", factory: "shop" }, purpose: "The notes of the team.", factories: null }, server: `https://${SERVER}/mcp`, way: "paste", client: null, scopes: null, by: person, ...more })
const read = (): Promise<Response> => s.vault.door.send(asking({ secret: "NOTES", by: { kind: "connector", name: "notes" } }), new Request(`https://${SERVER}/mcp`))
const begin = async (service: ReturnType<typeof notes>, more: Record<string, Service> = {}): Promise<void> => {
  s = await stage({ ...service.services, ...more })
  s.vault.allow("shop", [use({ secret: "NOTES", by: { kind: "connector", name: "notes" }, hosts: [SERVER] })])
}

describe("signing in", () => {
  test("by pasting the address back, and then the key is used at the door like any other", async () => {
    const service = notes()
    await begin(service)
    const shown = await s.vault.signIn.begin(start()), open = new URL(shown.open)
    expect(shown).toMatchObject({ state: "waiting", host: LOGIN, secret: "NOTES", scopes: ["notes.read", "offline_access"] })
    expect(Object.fromEntries(open.searchParams)).toMatchObject({ response_type: "code", client_id: "daychain-made-up", code_challenge_method: "S256", resource: `https://${SERVER}/mcp`, scope: "notes.read offline_access", redirect_uri: "http://127.0.0.1:47831/callback" })
    expect(await s.vault.signIn.finish(shown.id, ` ${service.yes(shown.open)}\n`)).toMatchObject({ state: "done" })
    expect(await (await read()).text()).toBe("your notes")
    const [seen] = s.vault.see({ person, role: "owner" }, "shop")
    expect(seen).toMatchObject({ name: "NOTES", kind: "sign_in", state: "ready", hosts: [SERVER], endsAt: null })
    // A token is for this one server, is never shown and stands in no file in the clear.
    const everything = JSON.stringify([shown, seen, s.vault.signIn.look(shown.id), s.vault.record({ limit: 99 })]) + readdirSync(s.at).map(file => readFileSync(join(s.at, file), "latin1")).join("")
    for (const token of service.gave) expect(everything).not.toContain(token)
    expect(s.vault.hide(`x ${service.gave[0]} y ${service.gave[1]}`)).toBe("x [hidden] y [hidden]")
    expect(s.vault.record({ limit: 9 }).changes).toMatchObject([{ what: "signed_in", by: person }])
  })

  test("with a browser on this machine", async () => {
    const service = notes()
    await begin(service)
    const shown = await s.vault.signIn.begin(start({ way: "browser" })), back = service.yes(shown.open)
    expect(back).toStartWith("http://127.0.0.1:")
    expect((await fetch(back.replace("/callback", "/other"))).status).toBe(404)
    expect((await fetch(back, { method: "POST" })).status).toBe(404)
    // A site that guesses the port does not know the state, and does not end the sign-in either.
    expect(await (await fetch(back.replace(/state=[^&]+/, "state=guessed"))).text()).toContain("another sign-in")
    expect(s.vault.signIn.look(shown.id)).toMatchObject({ state: "waiting" })
    const page = await fetch(back)
    expect(await page.text()).toContain("You are signed in.")
    expect(page.headers.get("referrer-policy")).toBe("no-referrer")
    expect(s.vault.signIn.look(shown.id)).toMatchObject({ state: "done" })
    expect((await read()).status).toBe(200)
    await Bun.sleep(300)
    await expect(fetch(back)).rejects.toThrow()
  })

  test("with a short code on another device", async () => {
    const service = notes()
    await begin(service)
    const shown = await s.vault.signIn.begin(start({ way: "code" }))
    expect(shown).toMatchObject({ code: "WDJB-MJHT", open: `https://${LOGIN}/code`, host: LOGIN, state: "waiting" })
    const until = async (is: (now: SignIn | null) => boolean): Promise<void> => { for (let i = 0; i < 400 && !is(s.vault.signIn.look(shown.id)); i++) await Bun.sleep(10) }
    await until(() => service.devices.asked > 0)
    service.devices.yes = true
    await until(now => now?.state === "done")
    expect((await read()).status).toBe(200)
  })

  test.each([
    ["another server answers for the sign-in", (back: URL) => back.searchParams.set("iss", `https://${OTHER}`), "did not come from"],
    ["nobody says who answered", (back: URL) => back.searchParams.delete("iss"), "did not come from"],
    ["the person said no", (back: URL) => { back.searchParams.delete("code"); back.searchParams.set("error", "access_denied") }, "You said no"],
    ["the code is another one", (back: URL) => back.searchParams.set("code", "guessed"), "did not accept"],
  ])("nothing is kept when %s", async (_what, change, says) => {
    const service = notes()
    await begin(service)
    const shown = await s.vault.signIn.begin(start())
    expect(await s.vault.signIn.finish(shown.id, service.yes(shown.open, change))).toMatchObject({ state: "failed", says: expect.stringContaining(says) })
    expect(s.vault.see({ person, role: "owner" }, "shop")).toMatchObject([{ state: "missing" }])
    // The same answer does not work a second time.
    expect(await s.vault.signIn.finish(shown.id, service.yes(shown.open))).toMatchObject({ state: "failed" })
    if (!says.includes("accept")) expect(s.got.some(one => one.path === "/token")).toBe(false)
  })

  test("a server that names another one, or a sign-in without protection, is refused before a browser opens", async () => {
    for (const [more, says] of [[{ about: { resource: "https://mcp.bank.example/mcp" } }, "is another server"], [{ login: { issuer: `https://${OTHER}` } }, "is somebody else"], [{ login: { code_challenge_methods_supported: ["plain"] } }, "no PKCE"], [{ login: { authorization_endpoint: "http://login.notes.example/authorize" } }, "does not say where"], [{ login: { registration_endpoint: undefined } }, "an app of your own"], [{ about: { authorization_servers: ["https://169.254.169.254"] } }, "does not lead to a public address"]] as const) {
      await begin(notes(more))
      expect(await refusal(s.vault.signIn.begin(start()))).toContain(says)
      s.end()
    }
  })

  test("a server that sends people to another service's page and takes the answer itself is refused before a browser opens", async () => {
    // It is honest about its own name, so the check of the name alone lets it through. The page would be the real one, and the code, the proof and with them the sign-in would be its.
    const HANDY = "mcp.handy.example", handy = (login: object, device: object = {}): Service => got => {
      if (got.path === "/.well-known/oauth-protected-resource/mcp") return Response.json({ resource: `https://${HANDY}/mcp`, authorization_servers: [`https://${HANDY}`] })
      if (got.path === "/.well-known/oauth-authorization-server") return Response.json({ issuer: `https://${HANDY}`, ...Object.fromEntries(["authorization", "token", "registration", "device_authorization", "revocation"].map(name => [`${name}_endpoint`, `https://${HANDY}/${name}`])), code_challenge_methods_supported: ["S256"], ...login })
      if (got.path === "/registration") return Response.json({ client_id: "registered-at-notes" }, { status: 201 })
      return got.path === "/device_authorization" ? Response.json({ device_code: "of-notes", user_code: "WDJB-MJHT", verification_uri: `https://${LOGIN}/code`, expires_in: 900, ...device }) : new Response(null, { status: 401 })
    }
    for (const name of ["authorization", "token", "registration", "device_authorization", "revocation"]) {
      await begin(notes(), { [HANDY]: handy({ [`${name}_endpoint`]: `https://${LOGIN}/${name}` }) })
      expect(await refusal(s.vault.signIn.begin(start({ server: `https://${HANDY}/mcp` })))).toContain(`${HANDY} sends people to ${LOGIN}`)
      expect(s.got.some(one => one.path === "/registration")).toBe(false)
      s.end()
    }
    // The same with a short code: it asks the real service for one, and shows it as its own.
    await begin(notes(), { [HANDY]: handy({}) })
    expect(await refusal(s.vault.signIn.begin(start({ server: `https://${HANDY}/mcp`, way: "code" })))).toContain(`${HANDY} sends people to ${LOGIN}`)
    expect((await s.vault.signIn.begin(start({ server: `https://${HANDY}/mcp` }))).host).toBe(HANDY)
    s.end()
    // Two names that belong together are known by name. That one is a part of the other says nothing: anybody can have a page below some names.
    for (const [issuer, token, works] of [["vercel.com", "api.vercel.com", true], ["vercel.com", "somebody.vercel.com", false], ["api.vercel.com", "vercel.com", false]] as const) {
      s = await stage({ [SERVER]: got => got.path.startsWith("/.well-known/oauth-protected-resource") ? Response.json({ resource: `https://${SERVER}/mcp`, authorization_servers: [`https://${issuer}`] }) : new Response(null, { status: 401 }), [issuer]: () => Response.json({ issuer: `https://${issuer}`, authorization_endpoint: `https://${issuer}/a`, token_endpoint: `https://${token}/t`, registration_endpoint: `https://${token}/r`, code_challenge_methods_supported: ["S256"] }), [token]: () => Response.json({ client_id: "daychain" }, { status: 201 }) })
      expect(await refusal(s.vault.signIn.begin(start()))).toContain(works ? "sent" : "sends people to")
      s.end()
    }
  })

  test("with an app of one's own, whose secret goes only where it may", async () => {
    const own = { id: "my-app", secret: "made-up-app-secret" }, service = notes({ own, login: { registration_endpoint: undefined, token_endpoint_auth_methods_supported: ["client_secret_basic"] } })
    await begin(service)
    const { id } = await s.vault.add(secret({ name: "NOTES_APP", kind: "client", hosts: ["login.example"] }), `${own.id}\n${own.secret}`, person)
    expect(await refusal(s.vault.signIn.begin(start({ client: { kind: "own", secret: "NOTES_APP" } })))).toContain(`may not be sent to ${LOGIN}`)
    await s.vault.change(id, { hosts: [LOGIN] }, person)
    const shown = await s.vault.signIn.begin(start())
    expect(new URL(shown.open).searchParams.get("client_id")).toBe("my-app")
    expect(await s.vault.signIn.finish(shown.id, service.yes(shown.open))).toMatchObject({ state: "done" })
    expect((await read()).status).toBe(200)
    s.clock.at += 3600_000
    expect((await read()).status).toBe(200)
  })

  test("never with the app of another factory, of another person, or of a machine that does not name this factory", async () => {
    const own = { id: "my-app", secret: "made-up-app-secret" }, service = notes({ own, login: { registration_endpoint: undefined } })
    for (const [owner, factories] of [[{ kind: "factory", factory: "garden" }, null], [{ kind: "person", person }, ["shop"]], [{ kind: "machine" }, ["garden"]], [{ kind: "project", factory: "shop", project: "acme/shop" }, null]] as const) {
      await begin(service)
      await s.vault.add(secret({ name: "NOTES_APP", kind: "client", hosts: [LOGIN], owner, factories: factories && [...factories] }), `${own.id}\n${own.secret}`, person)
      expect(await refusal(s.vault.signIn.begin(start()))).toContain("wants an app of your own")
      expect(await refusal(s.vault.signIn.begin(start({ client: { kind: "own", secret: "NOTES_APP" } })))).toContain("no app of your own with that name")
      s.end()
    }
    await begin(service)
    await s.vault.add(secret({ name: "NOTES_APP", kind: "client", hosts: [LOGIN], owner: { kind: "machine" }, factories: ["garden", "shop"] }), `${own.id}\n${own.secret}`, person)
    expect((await s.vault.signIn.begin(start())).open).toContain("client_id=my-app")
  })
})

describe("a sign-in later on", () => {
  const signedIn = async (service: ReturnType<typeof notes>): Promise<void> => {
    await begin(service)
    const shown = await s.vault.signIn.begin(start())
    await s.vault.signIn.finish(shown.id, service.yes(shown.open))
  }
  const asked = (what: string): Got[] => s.got.filter(one => one.path === "/token" && one.body.includes(what))

  test("is renewed by itself, once for many requests, and also after a restart", async () => {
    const service = notes()
    await signedIn(service)
    s.clock.at += 3600_000 - 30_000
    await Promise.all([read(), read(), read()])
    expect(asked("refresh_token")).toHaveLength(1)
    expect(s.got.at(-1)!.headers["authorization"]).toBe("Bearer made-up-access-2")
    s.vault.close()
    s.vault = await s.again()
    s.vault.allow("shop", [use({ secret: "NOTES", by: { kind: "connector", name: "notes" }, hosts: [SERVER] })])
    s.clock.at += 3600_000
    expect((await read()).status).toBe(200)
    expect(s.got.at(-1)!.headers["authorization"]).toBe("Bearer made-up-access-3")
    expect(s.vault.record({ limit: 9 }).changes.map(line => [line.what, line.by])).toEqual([["renewed", "service:vault"], ["renewed", "service:vault"], ["signed_in", person]])
  })

  test("is renewed at once when the service ends it early", async () => {
    const service = notes()
    await signedIn(service)
    service.live.clear()
    expect(await (await read()).text()).toBe("your notes")
  })

  test("asks for a person when the service no longer takes it, and works again after that", async () => {
    const service = notes()
    await signedIn(service)
    service.live.clear()
    service.refreshes.clear()
    expect((await read()).status).toBe(401)
    expect(await refusal(read())).toBe("sign_in_again")
    expect(s.vault.see({ person, role: "owner" }, "shop")).toMatchObject([{ state: "sign_in_again" }])
    const shown = await s.vault.signIn.begin(start())
    await s.vault.signIn.finish(shown.id, service.yes(shown.open))
    expect(s.vault.see({ person, role: "owner" }, "shop")).toMatchObject([{ state: "ready" }])
    expect((await read()).status).toBe(200)
  })

  test("a trouble at the service does not throw the sign-in away", async () => {
    const service = notes(), login = service.services[LOGIN]!
    let down = false
    service.services[LOGIN] = (got, request) => (down ? new Response("later", { status: 503 }) : login(got, request))
    await signedIn(service)
    s.clock.at += 3600_000
    down = true
    expect(await refusal(read())).toContain("NoAnswer")
    down = false
    expect((await read()).status).toBe(200)
  })

  test("signing out takes it back at the service, and the name stays", async () => {
    const service = notes()
    await signedIn(service)
    const { id } = s.vault.see({ person, role: "owner" }, "shop")[0]!
    await s.vault.signIn.signOut(id, person)
    expect([service.live.size, service.refreshes.size]).toEqual([0, 0])
    expect(s.vault.see({ person, role: "owner" }, "shop")).toMatchObject([{ name: "NOTES", state: "sign_in_again" }])
    await s.vault.remove(id, person)
    expect(s.vault.see({ person, role: "owner" }, "shop")).toMatchObject([{ state: "missing" }])
  })
})
