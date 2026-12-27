// How a factory is reached: on this computer, over ssh with a stand-in for the server, and what is typed for its place.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { places } from "../../linux/src/contract"
import { makeClient, NoAnswer } from "../../api/src/client"
import vectors from "../../shell/connect/contract/vectors.json"
import { HERE, HERE_NAME, openConnections, signInHere } from "../src/connections"
import { readPrivate, writePrivate } from "../src/files"
import { openLineIn, knownServers } from "../src/lines"
import { readLogin, readPlace, samePlace, spelled, whereOf } from "../src/places"
import { forgetServer, lookAtServer, sshLine, trustServer, whyNot } from "../src/ssh"
import { program, throwaway, trouble } from "./help"
import { standIn, type StandIn } from "./stand-in"

describe("the place of a factory", () => {
  test("the logins of the app's own examples", () => {
    for (const { typed, gives } of vectors.targets.good) { expect([typed, readLogin(typed)]).toEqual([typed, gives]); expect(readLogin(spelled(gives))).toEqual(gives) }
    for (const typed of vectors.targets.bad) expect([typed, readLogin(typed)]).toEqual([typed, null])
  })
  test("a login, an address, or here", () => {
    expect(readPlace("here", "/x")).toEqual({ kind: "here", home: "/x" })
    expect(readPlace("https://factory.example.com", "/x")).toEqual({ kind: "https", host: "factory.example.com", port: 443 })
    expect(readPlace("anna@build-01:2222/acme", "/x")).toEqual({ kind: "ssh", user: "anna", host: "build-01", port: 2222, factory: "acme" })
    for (const typed of ["http://factory.example.com", "https://anna:word@factory.example.com", "https://factory.example.com/path", "https://factory.example.com/?a=1", "build-01/", "build-01/Acme", "build-01/a/b", "-oProxyCommand=x", "https://"]) expect([typed, readPlace(typed, "/x")]).toEqual([typed, null])
    for (const typed of ["https://factory.example.com:8443", "anna@build-01:2222/acme", "[::1]"]) expect(whereOf(readPlace(typed, "/x")!)).toBe(typed)
    expect(samePlace(readPlace("https://Factory.example.com:443", "/x")!, readPlace("https://factory.example.com", "/x")!)).toBe(true)
  })
})

describe("on this computer", () => {
  const { home, env, done } = throwaway(), open = () => openLineIn(env, { kind: "here", home: env["DAYCHAIN_HOME"]! }, { timeoutMs: 2_000 })
  let factory: StandIn | undefined
  afterAll(() => { factory?.stop(); done() })
  test("off, or never there: said, and no state folder is begun", async () => {
    expect((await trouble(open()))).toBeInstanceOf(NoAnswer)
    const desk = openConnections({ env })
    await trouble(desk.client((await desk.all())[0]!, null))
    expect([existsSync(env["DAYCHAIN_HOME"]!), existsSync(join(home, "client/people"))]).toEqual([false, false])
  })
  test("another program on its port gets nothing", async () => {
    const heard: string[] = [], other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(request) { heard.push(`${request.url} ${request.headers.get("authorization")}`); return Response.json({ ok: true }) } })
    try {
      mkdirSync(env["DAYCHAIN_HOME"]!, { recursive: true, mode: 0o700 }); writeFileSync(join(env["DAYCHAIN_HOME"]!, "config.json"), JSON.stringify({ port: other.port }))
      const desk = openConnections({ env }), here = (await desk.all())[0]!
      desk.keep(here, null, "person-secret-0123456789")
      expect((await trouble(desk.client(here, null))).message).toContain("Nothing was sent to it")
      expect(heard.join()).not.toContain("person-secret")
      desk.forget(here, null)
    } finally { await other.stop(true) }
  })
  test("a folder in which others can write is not trusted", async () => {
    chmodSync(env["DAYCHAIN_HOME"]!, 0o777)
    expect((await trouble(open())).message).toContain("Others can write")
    chmodSync(env["DAYCHAIN_HOME"]!, 0o700)
  })
  test("its socket, and a sign-in that is made once, also by two at the same time", async () => {
    factory = standIn(home, env)
    const [a, b] = [openConnections({ env }), openConnections({ env })], here = (await a.all())[0]!
    const [one, two] = await Promise.all([signInHere(a, here), signInHere(b, here)])
    expect(one).toEqual(two)
    const file = join(home, "client/people", `${HERE}.json`)
    expect([statSync(file).mode & 0o777, statSync(dirname(file)).mode & 0o777]).toEqual([0o600, 0o700])
    const client = await a.client(here, null)
    expect((await client.call("me.get", {})).kind).toBe("person")
    expect(factory.seen.at(-1)).toMatchObject({ name: "me.get", token: one.token, agent: "daychain-command" })
  })
})

describe("over ssh", () => {
  const { home, env, done } = throwaway(), root = realpathSync(home), known = knownServers(env), at = places("acme", root)
  let factory: StandIn, ssh: string
  const to = { user: "anna", host: "build-01", port: null }, o = () => ({ env, known, timeoutMs: 8_000, program: ssh })
  beforeAll(() => {
    // The bridge of linux/ itself, in a root of its own. What ssh would run on the server is the last word.
    mkdirSync(at.settings, { recursive: true }); mkdirSync(at.run, { recursive: true }); chmodSync(dirname(at.run), 0o755); chmodSync(at.run, 0o750)
    writeFileSync(at.card, JSON.stringify({ v: 1, short: "acme", name: "The acme", updating: false }))
    factory = standIn(home, env, { at: at.run })
    ssh = program(home, "ssh", `for last; do :; done\nset -- $last\nshift 2\nprintf 'Welcome to build-01\\n\\033[31mhello\\n'\nexec "${process.execPath}" "${join(import.meta.dir, "../../linux/test/bridge/bridge-main.ts")}" "${root}" "$@"`)
  })
  afterAll(() => { factory.stop(); done() })
  test("many calls at once through one pipe, an answer in one piece, a stream beside it", async () => {
    const line = await sshLine(to, "acme", o()), client = makeClient(line, { kind: "person", token: "person-anna-0123456789" }, { surface: "command" })
    try {
      const stop = new AbortController(), events = client.follow({ types: ["goal."] }, { signal: stop.signal })[Symbol.asyncIterator](), first = events.next()
      const all = await Promise.all(Array.from({ length: 20 }, () => client.call("factory.status", {})))
      expect(all.every(it => Array.isArray(it.waiting))).toBe(true)
      expect(await first).toEqual({ done: false, value: { still: true } })
      const next = events.next()
      factory.tell({ type: "goal.done", id: "G1", project: "garden-shop", says: "Search works." })
      expect(((await next).value as { data: { says: string } }).data.says).toBe("Search works.")
      stop.abort(); await events.return?.()
      expect(factory.seen.at(-1)!.token).toBe("person-anna-0123456789")
    } finally { client.close() }
  }, 20_000)
  test("what ssh says is never shown, only what it means", async () => {
    const fail = (said: string, code: number) => { ssh = program(home, "ssh-bad", `printf '%s' ${JSON.stringify(said)} >&2; exit ${code}`); return trouble(sshLine(to, "acme", o())) }
    for (const [said, code, means] of [["anna@build-01: Permission denied (publickey).\nevil \u001b[31m", 255, "did not accept this computer's key"], ["Host key verification failed.", 255, "does not know build-01 yet"], ["@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @", 255, "different key than before"], ["ssh: connect to host build-01 port 22: Connection refused", 255, "does not answer"], ["bash: daychain: command not found", 127, "There is no Daychain on build-01"]] as const) {
      const error = await fail(said, code)
      expect(error.message).toContain(means); expect(`${error.message} ${error.next}`).not.toContain("evil"); expect(error.code).toBe(5)
    }
    expect(whyNot(null, "", to).message).toBe("build-01 does not answer.")
  })
  test("the key of a new server: shown, kept after a yes, and gone with the last factory there", async () => {
    // The stand-in writes the key into the copy of the list, as ssh does with accept-new, and lets nobody in.
    const key = "AAAAC3NzaC1lZDI1NTE5AAAAIB0Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmE="
    ssh = program(home, "ssh-first", `for one; do case "$one" in UserKnownHostsFile=*) f=$(printf '%s' "$one" | sed 's/^UserKnownHostsFile="//; s/"$//; s/%%/%/g');; esac; done\ngrep -q build-01 "$f" 2>/dev/null || echo "build-01 ssh-ed25519 ${key}" >> "$f"\necho "Permission denied (publickey)." >&2; exit 255`)
    const found = (await lookAtServer(to, o()))!
    expect(found).toMatchObject({ kind: "ssh-ed25519", fingerprint: expect.stringMatching(/^SHA256:[A-Za-z0-9+/]{43}$/) })
    expect(readPrivate(known) ?? "").toBe("")
    writePrivate(known, "other ssh-ed25519 AAAA other\n")
    trustServer(to, found, known); trustServer(to, found, known)
    expect(readFileSync(known, "utf8").trim().split("\n").length).toBe(2)
    expect(await lookAtServer(to, o())).toBeNull()
    forgetServer(to, known)
    expect(readFileSync(known, "utf8")).toBe("other ssh-ed25519 AAAA other\n")
  })
})

describe("the list of factories", () => {
  const { home, env, done } = throwaway(), desk = openConnections({ env })
  afterAll(done)
  test("the first is on this computer, others are added, chosen and taken away with their sign-ins", async () => {
    const far = await desk.add({ name: "Garden", place: readPlace("https://factory.example.com", "")!, off: false, key: null })
    expect((await desk.all()).map(it => it.name)).toEqual(["home", "Garden"])
    expect((await desk.add({ name: "Another name", place: far.place, off: false, key: null })).id).toBe(far.id)
    expect((await trouble(desk.add({ name: "garden", place: readPlace("https://other.example.com", "")!, off: false, key: null }))).message).toContain("already have")
    const folder = join(home, "shop"); mkdirSync(join(folder, ".git"), { recursive: true }); mkdirSync(join(folder, "deep"))
    expect((await desk.find(null, folder))!.id).toBe(HERE)
    await desk.use(far.id, folder)
    expect([(await desk.find(null, join(folder, "deep")))!.id, (await desk.find(null, home))!.id, (await desk.find("GARDEN", home))!.id]).toEqual([far.id, HERE, far.id])
    desk.keep(far, null, "person-x"); desk.keep(far, "codex", "dcp_x", { program: "codex-anna", ends: 1 })
    expect([desk.programs(far), desk.programOf(far, "codex")]).toEqual([["codex"], "codex-anna"])
    await desk.remove(far.id)
    expect([(await desk.find(null, folder))!.id, desk.signInOf(far, null), desk.signInOf(far, "codex")]).toEqual([HERE, null, null])
  })
  test("twenty changes at the same time are twenty entries", async () => {
    await Promise.all(Array.from({ length: 20 }, (_, i) => openConnections({ env }).add({ name: `f${i}`, place: readPlace(`https://f${i}.example.com`, "")!, off: false, key: null })))
    expect((await desk.all()).length).toBe(21)
  })
  test("the app's list is read and never written, names that are taken are marked, and what it cannot read is left out", async () => {
    const file = join(env["DAYCHAIN_APP_FOLDER"]!, "connections.json"), record = (id: string, name: string, place: object) => ({ id, name, place, added: 1, off: false, factory: null })
    mkdirSync(dirname(file), { recursive: true })
    const text = JSON.stringify({ v: 1, connections: [record(`c_${"a".repeat(22)}`, "f1", { kind: "ssh", user: null, host: "build-02", port: null, factory: "acme" }), record(`c_${"b".repeat(22)}`, "same place", { kind: "https", host: "f2.example.com", port: 443 }), record("../../x", "bad", { kind: "https", host: "x", port: 443 })] })
    writeFileSync(file, text)
    const found = (await desk.all()).filter(it => it.app)
    expect(found.map(it => it.name)).toEqual(["f1 (app)"])
    expect((await trouble(desk.change(found[0]!.id, it => { it.off = true }))).next).toBe("Change it there.")
    expect(readFileSync(file, "utf8")).toBe(text)
    writeFileSync(file, "{ half")
    expect((await desk.all()).some(it => it.app)).toBe(false)
  })
  test("a list that cannot be read is said and not replaced", async () => {
    const file = join(home, "client/factories.json"), before = readFileSync(file, "utf8")
    writePrivate(file, before.slice(0, 40))
    expect((await trouble(desk.all())).message).toContain("is damaged")
    expect(readFileSync(file, "utf8")).toBe(before.slice(0, 40))
    writePrivate(file, before)
  })
  test("no name of a program leads to another folder", () => { for (const as of ["../../x", "a/b", "", ".x"]) expect(() => desk.keep({ ...{ id: HERE, name: "home", place: { kind: "here", home }, added: 0, off: false, key: null, app: false } }, as, "x")).toThrow() })
  test("a sign-in from the environment is used and kept nowhere", async () => {
    const other = openConnections({ env: { ...env, DAYCHAIN_TOKEN: `dcp_${"x".repeat(43)}` } }), here = (await other.all())[0]!
    expect(other.signInOf(here, null)?.kind).toBe("program")
    expect(desk.signInOf(here, null)).toBeNull()
  })
})

describe("on a server", () => {
  const { home, env, done } = throwaway(), root = mkdtempSync("/tmp/daychain-way-"), at = places("acme", root)
  let door: { stop(now: boolean): unknown } | null = null
  mkdirSync(at.settings, { recursive: true }); mkdirSync(at.run, { recursive: true }); chmodSync(dirname(at.run), 0o755); chmodSync(at.run, 0o750)
  writeFileSync(at.card, JSON.stringify({ v: 1, short: "acme", name: "Acme shop", updating: false }))
  const open = (): void => { door = Bun.serve({ unix: join(at.run, "door.sock"), fetch: () => Response.json({ ok: true }) } as unknown as Parameters<typeof Bun.serve>[0]) }
  afterAll(() => { door?.stop(true); done(); rmSync(root, { recursive: true, force: true }) })
  test("its factory is found by itself, reached through its door, and signed in to with a code", async () => {
    const desk = openConnections({ env, server: root }), [found, ...others] = await desk.all()
    expect([found, others]).toEqual([expect.objectContaining({ id: "c_server_acme", name: "acme", place: { kind: "here", home: at.run } }), []])
    expect((await trouble(desk.bare(found!))).message).toBe("The factory acme of this server does not answer.")
    open()
    const refused = await trouble(desk.client(found!, null))
    expect([refused.message, refused.next]).toEqual(["You are not signed in at acme.", expect.stringContaining("server:invite")])
    desk.keep(found!, null, "person-x")
    ;(await desk.client(found!, null)).close()
    chmodSync(at.run, 0o777)
    expect((await trouble(desk.client(found!, null))).message).toBe("This login may not use the factory of this server.")
    chmodSync(at.run, 0o750)
    expect((await trouble(desk.change(found!.id, it => { it.name = "x" }))).message).toContain("by itself")
  })
  test("one of your own is still there when you made one", async () => {
    mkdirSync(env["DAYCHAIN_HOME"]!, { recursive: true })
    expect((await openConnections({ env, server: root }).all()).map(it => it.name)).toEqual([HERE_NAME, "acme"])
    expect(existsSync(join(home, "client/people"))).toBe(true)
  })
})
