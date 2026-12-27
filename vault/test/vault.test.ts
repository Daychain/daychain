import { Database } from "bun:sqlite"
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { KeyPlace, Owner, Place, Viewer } from "../contract"
import { privateFile, systemd } from "../src/index"
import { newKeyBytes, open } from "../src/sealed"
import { asking, person, refusal, secret, stage, type Stage, use, VALUE } from "./stage"

let s: Stage
afterEach(() => s?.end())
const HOST = "mcp.linear.example", owner: Viewer = { person, role: "owner" }
const get = (): Promise<string> => s.vault.door.send(asking(), new Request(`https://${HOST}/`)).then(() => s.got.at(-1)!.headers["authorization"]!)
const begin = async (...rest: Parameters<typeof stage>): Promise<void> => { s = await stage({ [HOST]: () => new Response("fine") }, ...rest.slice(1) as []) }

describe("a secret", () => {
  test("is seen by everything but its value", async () => {
    await begin()
    s.vault.allow("shop", [use()])
    const made = await s.vault.add(secret({ hosts: ["MCP.Linear.Example."] }), `  ${VALUE}\n`, person)
    expect(made).toMatchObject({ name: "LINEAR", kind: "key", hosts: [HOST], state: "ready", uses: [use()], madeAt: s.clock.at, valueAt: s.clock.at, lastUsed: null, place: { in: "file" } })
    expect(await get()).toBe(`Bearer ${VALUE}`)
    const [seen] = s.vault.see(owner, "shop")
    expect(seen).toMatchObject({ lastUsed: { at: s.clock.at, host: HOST, by: { kind: "connector", name: "linear" } } })
    expect(JSON.stringify([made, seen, s.vault.record({ limit: 100 }), s.vault.status()])).not.toContain("made-up")
  })

  test.each([
    ["a value that is too short to hide", {}, "made-up", "shorter than 8"],
    ["no value", {}, null, "no value"],
    ["a key of two lines", {}, "made-up-value\r\nX-Evil: yes", "one line"],
    ["the value as its name", { name: "sk-made-up" }, VALUE, "Never put the secret itself"],
    ["no host", { hosts: [] }, VALUE, "to which hosts"],
    ["every host below a name", { hosts: ["*.linear.example"] }, VALUE, "exact name"],
    ["an address in place of a host", { hosts: ["https://mcp.linear.example"] }, VALUE, "exact name"],
    ["the value in the purpose", { purpose: `It is ${VALUE}` }, VALUE, "has the value in it"],
    ["the secret of an own app in the purpose", { kind: "client" as const, purpose: "It is made-up-app-secret" }, "my-app\nmade-up-app-secret", "has the value in it"],
    ["factories for one of a factory", { factories: ["garden"] }, VALUE, "only for that factory"],
    ["one of the machine for nobody in particular", { owner: { kind: "machine" } as Owner }, VALUE, "which factories"],
    ["a value and a place", { place: { in: "1password", ref: "op://Work/Linear/key" } as const }, VALUE, "not both"],
  ])("%s is refused and nothing is written", async (_what, more, value, says) => {
    await begin()
    const why = await refusal(s.vault.add(secret(more), value, person))
    expect(why).toContain(says)
    expect(why).not.toContain("made-up")
    expect(existsSync(join(s.at, "vault.sealed"))).toBe(false)
    expect(s.vault.record({ limit: 9 }).changes).toEqual([])
  })

  test("only a person puts one in, changes it or takes it out", async () => {
    await begin()
    const { id } = await s.vault.add(secret(), VALUE, person)
    for (const by of ["agent:coder-2", "service:learning", "machine:runner-1"] as const) for (const work of [() => s.vault.add(secret({ name: "B" }), VALUE, by), () => s.vault.replace(id, "another-value", by), () => s.vault.change(id, { hosts: ["evil.example"] }, by), () => s.vault.remove(id, by), () => s.vault.check(id, by)]) expect(await refusal(work())).toContain("Only a person")
    expect(s.vault.record({ limit: 9 }).changes).toHaveLength(1)
  })

  test("only the owner of this computer names a place outside the vault, because reading it starts a program or asks somebody else's vault", async () => {
    await begin()
    const ran = join(s.folder, "ran"), places = [{ in: "command", command: ["touch", ran] }, { in: "keychain", service: "Linear", account: "robin" }, { in: "1password", ref: "op://Work/Linear/key" }, { in: "hashicorp", url: "https://vault.house.example", path: "a", field: "b", token: "HOUSE" }] as const
    for (const place of places) for (const more of [{}, { owner: { kind: "person", person: "person:kim" } as Owner, factories: ["shop"] }]) expect(await refusal(s.vault.add(secret({ place: place as Place, ...more }), null, "person:kim"))).toContain("Only the owner of this computer")
    // A service that does not say who that is takes none at all.
    s.vault = await s.again({ machineOwner: undefined })
    for (const place of places) expect(await refusal(s.vault.add(secret({ place: place as Place }), null, person))).toContain("Only the owner of this computer")
    expect([existsSync(ran), existsSync(join(s.at, "vault.sealed"))]).toEqual([false, false])
    // Everybody else types the value in.
    expect(await s.vault.add(secret(), VALUE, "person:kim")).toMatchObject({ place: { in: "file" } })
  })

  test("one name for each owner, and a change keeps everything else", async () => {
    await begin()
    const { id } = await s.vault.add(secret(), VALUE, person)
    expect(await refusal(s.vault.add(secret(), "another-value", person))).toContain("already")
    s.clock.at += 5000
    expect(await s.vault.change(id, { hosts: [HOST, "api.linear.example"], purpose: "Issues." }, person)).toMatchObject({ id, purpose: "Issues.", hosts: [HOST, "api.linear.example"], valueAt: s.clock.at - 5000 })
    expect(await refusal(s.vault.change(id, { purpose: `now ${VALUE}` }, person))).toContain("has the value in it")
    s.vault.allow("shop", [use()])
    expect(await get()).toBe(`Bearer ${VALUE}`)
    expect(s.vault.record({ secret: "LINEAR", limit: 9 }).changes.map(line => [line.what, line.by])).toEqual([["changed", person], ["added", person]])
  })

  test("that ends is not used after that day, and a new value starts afresh", async () => {
    await begin()
    const { id } = await s.vault.add(secret({ endsAt: s.clock.at + 1000 }), VALUE, person)
    s.vault.allow("shop", [use()])
    await get()
    s.clock.at += 1000
    expect(await refusal(get())).toBe("ended")
    expect(s.vault.see(owner, null)).toMatchObject([{ state: "ended" }])
    expect(await s.vault.replace(id, "the-second-value", person)).toMatchObject({ state: "ready", endsAt: null })
    expect(await get()).toBe("Bearer the-second-value")
  })
})

describe("whose secret it is", () => {
  test("the nearest one is used, one of a person only when the rule says so, and what systemd gave wins", async () => {
    await begin()
    const add = (o: Owner, value: string) => s.vault.add(secret({ owner: o, factories: "factory" in o ? null : ["shop"] }), value, person)
    await add({ kind: "person", person }, "value-of-robin")
    s.vault.allow("shop", [use()])
    expect(await refusal(get())).toBe("missing")
    await add({ kind: "machine" }, "value-of-machine")
    expect(await get()).toBe("Bearer value-of-machine")
    await add({ kind: "factory", factory: "shop" }, "value-of-factory")
    expect(await get()).toBe("Bearer value-of-factory")
    await add({ kind: "project", factory: "shop", project: "acme/shop" }, "value-of-project")
    await add({ kind: "project", factory: "shop", project: "acme/other" }, "value-of-other-project")
    await add({ kind: "factory", factory: "garden" }, "value-of-garden")
    expect(await get()).toBe("Bearer value-of-project")
    s.vault.allow("shop", [use({ as: "person" })])
    expect(await get()).toBe("Bearer value-of-robin")
    expect(await refusal(s.vault.door.send(asking({ person: null }), new Request(`https://${HOST}/`)))).toBe("no_person")
    expect(await refusal(s.vault.door.send(asking({ person: "person:kim" }), new Request(`https://${HOST}/`)))).toBe("missing")

    const given = join(s.folder, "given")
    mkdirSync(given)
    writeFileSync(join(given, "secrets_LINEAR"), "value-of-systemd\n")
    writeFileSync(join(given, "secrets_LINEAR.hosts"), `${HOST}\n`)
    s.vault = await s.again({ given })
    s.vault.allow("shop", [use()])
    expect(await get()).toBe("Bearer value-of-systemd")
  })

  test("what systemd gave goes nowhere until whoever runs the server says where to, whatever an owner approves", async () => {
    const given = (files: Record<string, string>): string => { const at = join(s.folder, `given-${Object.values(files).join().length}`); mkdirSync(at); for (const [name, text] of Object.entries(files)) writeFileSync(join(at, name), text); return at }
    const connector = (host: string) => [use({ hosts: [host] }), use({ how: "handed", put: null, hosts: [host] })], provider = { kind: "provider", name: "gateway" } as const, model = (host: string) => use({ by: provider, how: "handed", put: null, roles: null, hosts: [host] })
    const hand = (more: Parameters<typeof asking>[0] = {}): Promise<string> => refusal(s.vault.door.hand(asking(more))), asModel = { by: provider, role: null }
    await begin()
    s.vault = await s.again({ given: given({ secrets_LINEAR: "value-of-systemd" }) })
    s.vault.allow("shop", [...connector(HOST), use({ how: "handed", put: null, hosts: [], by: { kind: "connector", name: "alone" } }), model(HOST)])
    const why = await s.vault.door.send(asking(), new Request(`https://${HOST}/`)).then(() => "sent", (error: Error) => error.message)
    expect(why).toBe("Whoever runs this server gave LINEAR and did not say to which hosts it may go. They write them into a file LINEAR.hosts next to it.")
    expect([await hand(), await hand({ by: { kind: "connector", name: "alone" } })]).toEqual(["wrong_host", "wrong_host"])
    // A model program gets the key of its provider as before: an owner said yes to that address and to the name of the key.
    expect(await hand(asModel)).toBe("sent")
    expect(s.vault.see(owner, null)).toMatchObject([{ name: "LINEAR", place: { in: "given" }, hosts: [] }])

    s.vault = await s.again({ given: given({ secrets_LINEAR: "value-of-systemd", "secrets_LINEAR.hosts": "MCP.Linear.Example., api.linear.example\n" }) })
    s.vault.allow("shop", [...connector(HOST), model(HOST)])
    expect(s.vault.see(owner, null)).toMatchObject([{ name: "LINEAR", hosts: [HOST, "api.linear.example"] }])
    expect([await get(), await hand(), await hand(asModel)]).toEqual(["Bearer value-of-systemd", "sent", "sent"])
    s.vault.allow("shop", [...connector("evil.example"), model("evil.example")])
    expect([await refusal(s.vault.door.send(asking(), new Request("https://evil.example/"))), await hand(), await hand(asModel)]).toEqual(["wrong_host", "wrong_host", "wrong_host"])
    // The list belongs to whoever gave the key. Nobody can make it longer here.
    expect(await refusal(s.vault.change("given:LINEAR", { hosts: ["evil.example"] }, person))).toContain("LINEAR.hosts")

    // A list that nobody can read is not the same as none.
    s.vault = await s.again({ given: given({ secrets_LINEAR: "value-of-systemd", "secrets_LINEAR.hosts": "https://*.linear.example/" }) })
    s.vault.allow("shop", [...connector(HOST), model(HOST)])
    expect([await refusal(get()), await hand(asModel)]).toEqual(["wrong_host", "wrong_host"])
    expect(s.got).toHaveLength(1)
  })

  test("where what systemd gave may go is said by the owner of the machine and nobody else", async () => {
    await begin()
    const given = join(s.folder, "given")
    mkdirSync(given)
    writeFileSync(join(given, "secrets_LINEAR"), "value-of-systemd")
    s.vault = await s.again({ given })
    s.vault.allow("shop", [use()])
    expect(await refusal(s.vault.change("given:LINEAR", { hosts: [HOST] }, "person:kim"))).toContain("Only the owner of this computer")
    expect(await refusal(get())).toBe("wrong_host")
    expect(await s.vault.change("given:LINEAR", { hosts: [HOST] }, person)).toMatchObject({ hosts: [HOST], place: { in: "given" } })
    expect(await get()).toBe("Bearer value-of-systemd")
  })

  test("a password goes to a connector's hosts only when whoever typed it in named them", async () => {
    await begin()
    const by = { kind: "connector", name: "data" } as const, { id } = await s.vault.add(secret({ kind: "password", hosts: [] }), "made-up-password", person)
    s.vault.allow("shop", [use({ by, how: "handed", put: null, hosts: ["data.example"] })])
    expect(await refusal(s.vault.door.hand(asking({ by })))).toBe("wrong_host")
    await s.vault.change(id, { hosts: ["data.example"] }, person)
    expect(await s.vault.door.hand(asking({ by }))).toBe("made-up-password")
    // The product that is tried reaches only what its own recipe names, and a program without a network reaches nothing.
    await s.vault.change(id, { hosts: [] }, person)
    s.vault.allow("shop", [use({ by, how: "handed", put: null, hosts: [] }), use({ by: { kind: "computer", project: "acme/shop" }, how: "handed", put: null, hosts: ["data.example"], roles: null })])
    expect(await s.vault.door.hand(asking({ by }))).toBe("made-up-password")
    expect(await s.vault.door.hand(asking({ by: { kind: "computer", project: "acme/shop" }, role: null }))).toBe("made-up-password")
  })

  test("one of the machine works only for the factories that it names", async () => {
    await begin()
    await s.vault.add(secret({ owner: { kind: "machine" }, factories: ["garden"] }), VALUE, person)
    s.vault.allow("shop", [use()])
    s.vault.allow("garden", [use()])
    expect(await refusal(get())).toBe("missing")
    expect((await s.vault.door.send(asking({ factory: "garden" }), new Request(`https://${HOST}/`))).status).toBe(200)
  })

  test("a factory never gets that of another, also when its files name it", async () => {
    await begin()
    await s.vault.add(secret(), VALUE, person)
    s.vault.allow("garden", [use()])
    expect(await refusal(s.vault.door.send(asking({ factory: "garden" }), new Request(`https://${HOST}/`)))).toBe("missing")
    expect(s.got).toHaveLength(0)
    expect(s.vault.see(owner, "garden").filter(item => item.state !== "missing")).toEqual([])
  })

  test("that of a person is put in, changed and tried by them alone, and others may only take it away", async () => {
    await begin()
    const mine = secret({ owner: { kind: "person", person }, factories: ["shop"] })
    expect(await refusal(s.vault.add(mine, VALUE, "person:kim"))).toContain("This belongs to robin")
    const { id } = await s.vault.add(mine, VALUE, person)
    for (const work of [() => s.vault.replace(id, "value-of-kim", "person:kim"), () => s.vault.change(id, { hosts: ["evil.example"] }, "person:kim"), () => s.vault.check(id, "person:kim"), () => s.vault.signIn.begin({ secret: { name: "NOTES", owner: { kind: "person", person }, purpose: "Notes.", factories: ["shop"] }, server: `https://${HOST}/`, way: "paste", client: null, scopes: null, by: "person:kim" })]) expect(await refusal(work())).toContain("This belongs to robin")
    expect(s.got).toHaveLength(0)
    expect((await s.vault.remove(id, "person:kim")).says[0]).toContain("is gone from this machine")
  })

  test("a second person sees what their role allows", async () => {
    await begin()
    s.vault.allow("shop", [use(), use({ secret: "GITHUB", hosts: ["api.github.example"] })])
    await s.vault.add(secret(), VALUE, person)
    await s.vault.add(secret({ owner: { kind: "person", person }, factories: ["shop"], purpose: "My own." }), "value-of-robin", person)
    const see = (viewer: Viewer) => s.vault.see(viewer, "shop").map(item => Object.keys(item).sort().join(" "))
    const least = "id name owner purpose state", member = "endsAt id kind lastUsed madeAt name owner purpose state uses valueAt"
    expect(see({ person: "person:kim", role: "viewer" })).toEqual([least, least, least])
    expect(see({ person: "person:kim", role: "member" })).toEqual([member, least, member])
    expect(see({ person: "person:kim", role: "owner" })[1]).toBe(least)
    expect(s.vault.see({ person: "person:kim", role: "owner" }, "shop")[0]).toMatchObject({ place: { in: "file" }, hosts: [HOST] })
    expect(s.vault.see({ person, role: "viewer" }, "shop")[1]).toMatchObject({ hosts: [HOST], place: { in: "file" } })
    expect(s.vault.see(owner, "shop")[2]).toMatchObject({ name: "GITHUB", state: "missing", purpose: "Asked for by the connector linear.", hosts: ["api.github.example"] })
  })

  test("removing says what stops, and where the key still works", async () => {
    await begin()
    s.vault.allow("shop", [use(), use({ by: { kind: "provider", name: "house" }, how: "handed", put: null, roles: null })])
    const { id } = await s.vault.add(secret(), VALUE, person)
    expect(s.vault.stops(id)).toEqual([`The connector linear stops and no longer reaches ${HOST}.`, `The provider house stops and no longer reaches ${HOST}.`])
    await s.vault.add(secret({ owner: { kind: "machine" }, factories: ["shop"] }), "value-of-machine", person)
    expect(s.vault.stops(id)[0]).toBe("The connector linear uses the LINEAR of the machine from then on.")
    expect((await s.vault.remove(id, person)).says).toEqual(["LINEAR is gone from this machine.", `It still works at ${HOST} until you end it there. Open the page where you made it and delete it.`])
    expect(await get()).toBe("Bearer value-of-machine")
  })
})

describe("the rules", () => {
  test("a list with a mistake in it leaves nothing allowed", async () => {
    await begin()
    await s.vault.add(secret(), VALUE, person)
    s.vault.allow("shop", [use()])
    await get()
    for (const wrong of [use({ hosts: ["*"] }), use({ hosts: [] }), use({ put: null }), use({ put: { header: "Host", before: "" } }), use({ put: { header: "x\r\ny", before: "" } }), use({ put: { header: "x-key", before: "a\r\nb" } }), use({ secret: "no name" }), use({ by: { kind: "person", person } })]) {
      s.vault.allow("shop", [use()])
      expect(() => s.vault.allow("shop", [use({ by: { kind: "connector", name: "other" } }), wrong])).toThrow()
      expect(await refusal(get())).toBe("no_rule")
    }
  })
})

describe("after a restart", () => {
  test("everything is there but the rules, which the service hands over again", async () => {
    await begin()
    await s.vault.add(secret(), VALUE, person)
    s.vault.allow("shop", [use()])
    await get()
    s.vault.close()
    expect(() => s.vault.see(owner, null)).toThrow("closed")
    s.vault = await s.again()
    expect(s.vault.status()).toMatchObject({ state: "open", secrets: 1, key: "private_file" })
    expect(s.vault.see(owner, null)).toMatchObject([{ name: "LINEAR", state: "ready", lastUsed: { host: HOST } }])
    expect(await refusal(get())).toBe("no_rule")
    s.vault.allow("shop", [use()])
    expect(await get()).toBe(`Bearer ${VALUE}`)
  })

  test("the folder and every file in it are for this user only", async () => {
    await begin()
    await s.vault.add(secret(), VALUE, person)
    expect(statSync(s.at).mode & 0o777).toBe(0o700)
    const files = readdirSync(s.at)
    expect(files.sort()).toEqual(["vault-record.db", "vault-record.db-shm", "vault-record.db-wal", "vault.key", "vault.sealed"])
    for (const file of files) expect([file, statSync(join(s.at, file)).mode & 0o777]).toEqual([file, 0o600])
  })

  test("a file without its key says so, is kept, and the values can be typed again", async () => {
    await begin()
    await s.vault.add(secret(), VALUE, person)
    s.vault.close()
    const before = readFileSync(join(s.at, "vault.sealed"))
    rmSync(join(s.at, "vault.key"))
    s.vault = await s.again()
    expect(s.vault.status()).toMatchObject({ state: "wrong_key", secrets: 0 })
    s.vault.allow("shop", [use()])
    // The names come from the rules, which come from the factory's files.
    expect(s.vault.see(owner, "shop")).toMatchObject([{ name: "LINEAR", state: "missing" }])
    expect(await refusal(get())).toBe("missing")
    expect(await refusal(s.vault.newKey())).toContain("does not open it")
    expect(readFileSync(join(s.at, "vault.sealed")).equals(before)).toBe(true)
    await s.vault.add(secret(), "typed-in-again", person)
    expect(await get()).toBe("Bearer typed-in-again")
    const [kept] = readdirSync(s.at).filter(file => file.startsWith("vault.unreadable-"))
    expect(readFileSync(join(s.at, kept!)).equals(before)).toBe(true)
  })

  test("a key that cannot be asked for is not taken for a missing one", async () => {
    await begin()
    await s.vault.add(secret(), VALUE, person)
    const locked: KeyPlace = { kind: "keychain", read: async () => { throw new Error("locked") }, write: async () => {} }
    await expect(s.again({ key: locked })).rejects.toThrow("locked")
    expect(readdirSync(s.at).some(file => file.includes("unreadable"))).toBe(false)
  })
})

describe("two programs at the same time", () => {
  test("four that all put secrets in at once lose none", async () => {
    await begin()
    const programs = ["A", "B", "C", "D"].map(name => Bun.spawn([process.execPath, join(import.meta.dir, "together.ts"), s.at, name, "10"], { stdout: "ignore", stderr: "pipe" }))
    for (const program of programs) { const said = await new Response(program.stderr).text(); expect([await program.exited, said]).toEqual([0, ""]) }
    s.vault = await s.again()
    expect(s.vault.status().secrets).toBe(40)
    expect(s.vault.record({ limit: 100 }).changes).toHaveLength(40)
  }, 30_000)

  test("one sees what the other has changed, and neither loses anything", async () => {
    await begin()
    const other = await s.again()
    s.vault.allow("shop", [use()])
    await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? s.vault : other).add(secret({ name: `KEY_${i}` }), `value-number-${i}`, person)))
    expect(s.vault.see(owner, null).filter(item => item.state === "ready")).toHaveLength(12)
    expect(other.see(owner, null)).toHaveLength(12)
    const { id } = await other.add(secret(), VALUE, person)
    expect(await get()).toBe(`Bearer ${VALUE}`)
    await other.replace(id, "changed-by-the-other", person)
    expect(await get()).toBe("Bearer changed-by-the-other")
    expect(s.vault.hide("it said changed-by-the-other")).toBe("it said [hidden]")
    await other.newKey()
    expect(await get()).toBe("Bearer changed-by-the-other")
    await s.vault.add(secret({ name: "LAST" }), "after-the-new-key", person)
    expect(other.see(owner, null)).toHaveLength(14)
  })
})

describe("a new key for the file", () => {
  test("the old one opens nothing any more", async () => {
    await begin()
    await s.vault.add(secret(), VALUE, person)
    const old = readFileSync(join(s.at, "vault.key"))
    await s.vault.newKey()
    const now = readFileSync(join(s.at, "vault.key")), file = readFileSync(join(s.at, "vault.sealed"))
    expect(now.equals(old)).toBe(false)
    expect(open(file, old)).toBeNull()
    expect(open(file, now)?.secrets).toHaveLength(1)
    s.vault.close()
    s.vault = await s.again()
    s.vault.allow("shop", [use()])
    expect(await get()).toBe(`Bearer ${VALUE}`)
  })

  test("wherever it is interrupted, the vault opens afterwards", async () => {
    // The program ends while the key is being stored: just before that, or just after.
    for (const stored of [false, true]) {
      await begin()
      await s.vault.add(secret(), VALUE, person)
      const real = privateFile(s.at), files = (): string => readdirSync(s.at).join(" ")
      const never = await s.again({ key: { ...real, write: async (key, instead) => { if (stored) await real.write(key, instead); await new Promise(() => {}) } } })
      void never.newKey()
      await Bun.sleep(30)
      expect(files()).toContain("vault.sealed.next")
      s.vault.close()
      s.vault = await s.again()
      expect(s.vault.status()).toMatchObject({ state: "open", secrets: 1 })
      expect(files()).not.toContain("next")
      s.vault.allow("shop", [use()])
      expect(await get()).toBe(`Bearer ${VALUE}`)
      s.end()
    }
  })

  test("from systemd: the administrator gives the new one and the old one for one start", async () => {
    const given = (name: string): string => join(s.folder, name)
    await begin()
    const [first, second] = [newKeyBytes(), newKeyBytes()]
    for (const [folder, files] of [["one", { "vault.key": first }], ["two", { "vault.key": second, "vault.key.old": first }], ["three", { "vault.key": second }]] as const) { mkdirSync(given(folder)); for (const [name, key] of Object.entries(files)) writeFileSync(join(given(folder), name), key) }
    for (const folder of ["one", "two", "three"]) {
      s.vault.close()
      s.vault = await s.again({ key: systemd(given(folder)) })
      if (folder === "one") await s.vault.add(secret(), VALUE, person)
      expect(s.vault.status()).toMatchObject({ state: "open", key: "systemd", secrets: 1 })
      expect(await refusal(s.vault.newKey())).toContain("only its administrator")
      expect(existsSync(join(s.at, "vault.key"))).toBe(false)
    }
    s.vault.allow("shop", [use()])
    expect(await get()).toBe(`Bearer ${VALUE}`)
  })
})

describe("a full disk and a broken record", () => {
  test("a change that cannot be written down does not happen", async () => {
    await begin()
    const { id } = await s.vault.add(secret(), VALUE, person)
    const before = readFileSync(join(s.at, "vault.sealed")), other = new Database(join(s.at, "vault-record.db"))
    other.exec("CREATE TRIGGER full BEFORE INSERT ON line BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END")
    for (const work of [() => s.vault.add(secret({ name: "B" }), "another-value", person), () => s.vault.replace(id, "another-value", person), () => s.vault.remove(id, person)]) expect(await refusal(work())).toBe("VaultFault: Nothing was changed: the disk is full.")
    other.exec("DROP TRIGGER full")
    other.close()
    s.vault.allow("shop", [use()])
    expect(await get()).toBe(`Bearer ${VALUE}`)
    // The bytes differ, because each writing has a number of its own. What is in it is the same.
    const key = readFileSync(join(s.at, "vault.key"))
    expect(open(readFileSync(join(s.at, "vault.sealed")), key)).toEqual(open(before, key))
  })

  test("no line of the record can be changed or taken out", async () => {
    await begin()
    await s.vault.add(secret(), VALUE, person)
    s.vault.allow("shop", [use()])
    await get()
    const db = new Database(join(s.at, "vault-record.db"))
    for (const sql of ["DELETE FROM line", "UPDATE line SET secret = 'X'", "DELETE FROM answer", "UPDATE answer SET result = '200'"]) expect(() => db.exec(sql)).toThrow("only added to")
    db.close()
  })
})

test("the record is read in parts, and by secret, factory and task", async () => {
  await begin()
  await s.vault.add(secret(), VALUE, person)
  s.vault.allow("shop", [use()])
  for (let i = 0; i < 5; i++) await s.vault.door.send(asking({ task: `T${i}` }), new Request(`https://${HOST}/`))
  const first = s.vault.record({ limit: 2 }).uses
  expect(first.map(line => line.task)).toEqual(["T4", "T3"])
  expect(s.vault.record({ limit: 9, before: first.at(-1)!.id })).toMatchObject({ uses: [{ task: "T2" }, { task: "T1" }, { task: "T0" }], changes: [{ what: "added" }] })
  expect(s.vault.record({ limit: 9, task: "T1" })).toMatchObject({ uses: [{ task: "T1" }], changes: [] })
  expect(s.vault.record({ limit: 9, factory: "garden" })).toEqual({ uses: [], changes: [] })
})

test("every value is taken out of a text, in the ways it is commonly written, also one that is no longer used", async () => {
  await begin()
  const { id } = await s.vault.add(secret(), VALUE, person)
  await s.vault.add(secret({ name: "PEM", kind: "password", hosts: [] }), "-----BEGIN MADE UP-----\nfirst-line-of-the-made-up-key\nsecond-line-of-the-made-up-key\n-----END MADE UP-----\n", person)
  await s.vault.add(secret({ name: "APP", kind: "client", hosts: ["login.example"] }), "app-name-shown\nmade-up-app-secret", person)
  await s.vault.replace(id, "the-second-value", person)
  const text = [VALUE, encodeURIComponent(VALUE), JSON.stringify({ a: VALUE }), Buffer.from(`robot:${VALUE}`).toString("base64"), "the-second-value", "> second-line-of-the-made-up-key", "app-name-shown", "made-up-app-secret"].join("\n")
  const hidden = s.vault.hide(text)
  for (const word of ["made-up", "second", "Value", "4711"]) expect(hidden).not.toContain(word)
  expect(hidden).toContain("app-name-shown")
})
