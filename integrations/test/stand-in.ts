// A factory that is not one: it answers the calls over a socket in its state folder, as the service does, with made-up things from the catalogue.
// What a person has to say yes to, the sign-ins and the words are real enough to go through a whole connect. The service's own tests are in api/.

import { createHash } from "node:crypto"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { HEADERS, PREFIX, type Ask, type Grant } from "../../api/contract"
import { problem } from "../../api/ends"
import { fakeClient, type FakeOptions } from "../../api/fake"
import { all, operation, params, sample, type ErrorCode, type Output } from "../../api/operations"
import type { Env } from "../src/files"
import { program } from "./help"

type OneEvent = Output<"events.stream">
export type StandIn = {
  seen: { name: string; input: any; token: string | null; key: string | null; agent: string | null }[]
  tell(event: Partial<OneEvent>): void
  words: Map<string, string>
  /** Whether the first word needs a new sign-in, as it does ten minutes after the last one. */
  oldSignIn: boolean
  stop(): void
}

const patterns = all.filter(([, it]) => it.http).map(([name, it]) => ({ name, method: it.http!.method, form: new RegExp(`^${PREFIX}${it.http!.path.replace(/\{(\w+)\}/g, "(?<$1>[^/]+)")}$`), fields: params(it.http!.path).length })).sort((a, b) => a.fields - b.fields)
const digest = (text: string): string => createHash("sha256").update(text).digest("base64url")

export function standIn(home: string, env: Env, o: FakeOptions & { at?: string } = {}): StandIn {
  const state = o.at ?? env["DAYCHAIN_HOME"]!, people = new Set<string>(), programs = new Map<string, { id: string; grant: Grant }>(), asks = new Map<string, Ask & { check: string; grant: Grant }>(), listeners = new Set<(event: OneEvent) => void>()
  mkdirSync(state, { recursive: true, mode: 0o700 })
  // The program that makes a sign-in for whoever can read the state folder.
  program(home, "daychaind", `echo "person-$$-$(date +%s)-0123456789"`)
  env["DAYCHAIN_SERVICE"] = join(home, "bin/daychaind")
  const fake = fakeClient(o), me: StandIn = { seen: [], words: new Map(), oldSignIn: false, tell(event) { for (const listen of listeners) listen({ ...(sample(operation("events.stream").out) as object), ...event } as OneEvent) }, stop: () => void server.stop(true) }
  let marks = 0
  const no = (status: number, code: ErrorCode, detail: string, more: { at?: string } = {}): Response => Response.json(problem(code, detail, more), { status }), data = (value: unknown, status = 200): Response => Response.json(value as object, { status, headers: { etag: '"v1"', [HEADERS.mark]: "ev_1" } })
  const server = Bun.serve({ unix: join(state, "door.sock"), idleTimeout: 0, async fetch(request: Request) {
    const url = new URL(request.url), { pathname } = url
    if (pathname === "/api/health") return Response.json({ ok: true })
    const found = patterns.map(it => ({ it, at: it.method === request.method ? it.form.exec(pathname) : null })).find(({ at }) => at)
    if (!found) return Response.json({ error: "There is nothing here." }, { status: 404 })
    const { name } = found.it, it = operation(name), token = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? null, input: Record<string, any> = Object.fromEntries(Object.entries(found.at!.groups ?? {}).map(([field, value]) => [field, decodeURIComponent(value)]))
    const kind = (field: string): string => { const schema = it.in.properties?.[field] as { type?: string | string[] } | undefined; return [schema?.type ?? "string"].flat()[0]! }
    for (const field of new Set(url.searchParams.keys())) if (field !== "fields") { const values = url.searchParams.getAll(field), one = (text: string): unknown => (["integer", "number"].includes(kind(field)) ? Number(text) : kind(field) === "boolean" ? text === "true" : text); input[field] = kind(field) === "array" ? values : one(values[0]!) }
    if (request.method === "POST" && !it.body) Object.assign(input, await request.json() as object)
    else if (it.body) await request.arrayBuffer()
    me.seen.push({ name, input, token, key: request.headers.get(HEADERS.key), agent: request.headers.get("user-agent") })
    if (token?.startsWith("person-")) people.add(token)
    const as = token ? programs.get(token) : undefined, person = token !== null && people.has(token)

    const ask = asks.get(String(input["ask"])) ?? [...asks.values()].find(one => one.code === input["ask"]), show = ({ check: _check, grant: _grant, ...rest }: NonNullable<typeof ask>): Ask => rest
    switch (name) {
      case "factory.health": return data({ ok: true })
      case "programs.request": {
        const id = `ask_${asks.size + 1}`, code = `K7Q${"ABCDEFGH"[asks.size]}`
        asks.set(id, { ...(sample(operation("asks.get").out) as unknown as Ask), id, code, operation: "programs.create" as never, state: "open", does: [`${input["says"]} may work here.`], costs: null, seen: digest(id).slice(0, 20), ways: [`daychain confirm ${code}`], ends: Date.now() + 3_600_000, check: input["check"], grant: input["grant"] })
        return data(show(asks.get(id)!), 202)
      }
      case "programs.fetch": {
        if (!ask || ask.check !== digest(input["proof"])) return no(404, "not-found", "There is no such request.")
        if (ask.state === "open") return no(409, "not-now", "Nobody has said yes yet.")
        if (ask.state !== "yes") return no(409, "settled", "The person said no.")
        const made = `dcp_${ask.id}_0123456789`, id = `${(ask.by.name || "program").toLowerCase().replace(/\W+/g, "-")}-1`, grant = ask.grant ?? { role: "member", may: ["work"], projects: null, limits: { usdPerDay: 10, usdPerGoal: 5, goalsPerDay: 10, callsPerMinute: 60, hours: null }, ends: Date.now() + 86_400_000 }
        programs.set(made, { id, grant })
        return data({ token: made, program: { ...(sample(operation("programs.fetch").out) as { program: object }).program, id, grant } })
      }
    }
    if (!as && !person) return no(401, "signed-out", "This sign-in is not known here.")
    const words = me.words
    switch (name) {
      case "me.get": return data({ ...(sample(it.out) as object), kind: as ? "program" : "person", program: as ? { ...(sample(operation("programs.fetch").out) as { program: object }).program, ...as } : null, device: as ? null : { ...(sample(operation("me.get").out) as { device: object }).device, id: `d_${digest(token!).slice(0, 8)}` } })
      case "asks.list": return data({ items: [...asks.values()].filter(one => one.state === "open").map(show), next: null, mark: null })
      case "asks.get": return ask ? data(show(ask)) : no(404, "not-found", "There is no request with this id or code.")
      case "asks.settle": {
        if (as) return no(403, "person-only", "A program can never answer this.")
        if (!ask) return no(404, "not-found", "There is no request with this id or code.")
        if (ask.state !== "open") return no(409, "settled", "It is settled already.")
        if (input["seen"] !== ask.seen) return no(409, "changed", "This is not what you saw.")
        if (input["yes"] && input["proof"]?.answer !== words.get("anna")) return no(400, "wrong", "That is not your word.", { at: "proof" })
        ask.state = input["yes"] ? "yes" : "no"
        return data(show(ask))
      }
      case "proofs.list": return data({ items: words.has("anna") ? [{ ...(sample(it.out) as { items: object[] }).items[0], kind: "word" }] : [] })
      case "proofs.add": {
        if (me.oldSignIn) { me.oldSignIn = false; people.clear(); return no(409, "not-now", "Your first way needs a sign-in that is less than ten minutes old.") }
        words.set("anna", input["answer"]); return data(sample(it.out))
      }
      case "events.stream": return new Response(new ReadableStream({ start(controller) {
        const write = (text: string): void => { try { controller.enqueue(new TextEncoder().encode(text)) } catch { listeners.delete(listen) } }, listen = (event: OneEvent): void => { if (!input["types"] || (input["types"] as string[]).some(type => event.type.startsWith(type))) write(`id: ev_${++marks}\nevent: event\ndata: ${JSON.stringify(event)}\n\n`) }
        listeners.add(listen); write(": here\n\n"); request.signal.addEventListener("abort", () => listeners.delete(listen))
      } }), { headers: { "content-type": "text/event-stream" } })
    }
    const answer = await fake.any(name, input, { ...(request.headers.get(HEADERS.try) ? { try: true } : {}) })
    if (answer.got === "problem") return Response.json(answer.problem, { status: answer.problem.code === "not-built" ? 501 : 400 })
    if (answer.got === "data") return data(answer.data)
    if (answer.got === "job") return data(answer.job, 202)
    if (answer.got === "try") return data(answer.trial)
    if (answer.got === "ask") return data(answer.ask, 202)
    return new Response(answer.got === "file" ? answer.body : null)
  } } as unknown as Parameters<typeof Bun.serve>[0])
  return me
}
