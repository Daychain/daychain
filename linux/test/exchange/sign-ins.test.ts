// Who gets in after an older record came back. Everything here is made and asked with the functions of the service and of api/.

import { afterAll, beforeEach, expect, test } from "bun:test"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Grant } from "../../../api/contract"
import { createPrograms } from "../../../api/src/programs"
import { type ApiStore, openApiStore } from "../../../api/src/store"
import { authenticate, startPairing } from "../../../server/src/auth"
import { openBook } from "../../../server/src/people/book"
import { secretsIn } from "../../../server/src/api"
import { openInlets } from "../../../server/src/loop/inlets"
import { openGitHubStore } from "../../../server/src/loop/github-store"
import { openTables } from "../../../server/src/loop/store"
import { openServiceDb } from "../../../server/src/projects/db"
import { openStore, type Store } from "../../../server/src/store"
import { signOut } from "../../src/restore/sign-ins"

const root = mkdtempSync(join(tmpdir(), "dx-sign-")), now = join(root, "now"), then = join(root, "then"), DAY = 86_400_000
afterAll(() => rmSync(root, { recursive: true, force: true }))
beforeEach(() => { for (const folder of [now, then]) { rmSync(folder, { recursive: true, force: true }); mkdirSync(folder) } })

type Book = ReturnType<typeof openBook>
const record = <T>(folder: string, does: (book: Book, store: Store) => T): T => { const store = openStore(join(folder, "control.db")); try { return does(openBook(store, Date.now), store) } finally { store.close() } }
const programs = <T>(folder: string, does: (programs: ReturnType<typeof createPrograms>, store: ApiStore) => T): T => {
  const store = openApiStore(join(folder, "api.db"))
  try { return does(createPrograms({ store, now: Date.now, person: id => ({ id, name: id, role: "owner" }) as never, costs: async () => ({ goals: [], tasks: [] }) }), store) } finally { store.close() }
}
const backUp = () => cpSync(now, then, { recursive: true })
const device = (book: Book, person: string, name: string) => book.addDevice(person, { name, surface: "desktop", way: "ssh", login: null }, null)
const getsIn = (token: string) => record(then, (_, store) => authenticate(store, token, Date.now()) !== null)
const grant = (role: Grant["role"]): Grant => ({ may: [], role, projects: null, limits: { callsPerMinute: 60 }, ends: Date.now() + 100 * DAY }) as unknown as Grant

test("no code and no invite of then works, also not one that was withdrawn since", () => {
  const ways = record(now, (book, store) => {
    const anna = book.firstOwner("Anna").person.id
    startPairing(store, "Anna", Date.now())
    return [book.makeInvite({ device: anna }, null, null), book.makeInvite({ person: "Eve", role: "owner" }, null, null), book.makeInvite({ person: "Bob", role: "member" }, { person: anna, device: device(book, anna, "Phone").device.id }, { address: "https://a.example", key: "k", hours: 100 })].map(({ invite }) => invite.id)
  })
  backUp()
  record(now, book => book.withdraw(ways[1]!))
  expect(signOut(then, now)).toBe("those-known-here")
  expect(record(then, (book, store) => [ways.filter(id => ["open", "waits-for-owner"].includes(book.getInvite(id)!.state)), store.sql.all("SELECT * FROM pairing")])).toEqual([[], []])
})

test("a device gets in when it could then and still can now", () => {
  const [phone, lost, gone, smaller, inProject, same] = record(now, book => {
    const [anna, bob, eve, kim, lee] = ["Anna", "Bob", "Eve", "Kim", "Lee"].map(name => book.add(name, "owner").id) as [string, string, string, string, string]
    book.setRole(kim, "member", null); book.setRole(lee, "member", null)
    book.setProjectRole(kim, "shop", "owner")
    return [device(book, anna, "Phone"), device(book, anna, "Lost"), device(book, bob, "Bob's"), device(book, eve, "Eve's"), device(book, kim, "Kim's"), device(book, lee, "Lee's")].map(({ token }) => token)
  }) as [string, string, string, string, string, string]
  backUp()
  record(now, book => {
    const of = (name: string) => book.devices().find(one => one.name === name)!
    book.signOut(of("Lost").id, false)
    book.remove(of("Bob's").person, null)
    book.setRole(of("Eve's").person, "viewer", null)
    book.setProjectRole(of("Kim's").person, "shop", null)
    // More than then is no reason to keep somebody out.
    book.setRole(of("Lee's").person, "owner", null)
  })
  expect(signOut(then, now)).toBe("those-known-here")
  expect({ phone: getsIn(phone), lost: getsIn(lost), gone: getsIn(gone), smaller: getsIn(smaller), inProject: getsIn(inProject), same: getsIn(same) }).toEqual({ phone: true, lost: false, gone: false, smaller: false, inProject: false, same: true })
})

test("a link to somebody outside stays only when it is still open", () => {
  record(now, (book, store) => {
    const anna = book.firstOwner("Anna").person.id
    for (const id of ["sh_open", "sh_ended"]) store.sql.run("INSERT INTO share(id, project, goal, by_person, form, hash, made, ends) VALUES(?,?,?,?,?,?,?,?)", id, "shop", "G1", anna, "page", "h", Date.now(), Date.now() + DAY)
  })
  backUp()
  record(now, (_, store) => store.sql.run("UPDATE share SET ended=1 WHERE id='sh_ended'"))
  signOut(then, now)
  expect(record(then, (_, store) => store.sql.all<{ id: string }>("SELECT id FROM share WHERE ended IS NULL").map(({ id }) => id))).toEqual(["sh_open"])
})

test("a program can do what it could then and still can now, and what is sent out no longer stays off", () => {
  const anna = { id: "anna", name: "Anna", role: "owner" } as never
  const keys = programs(now, (all, store) => {
    for (const id of ["h1", "h2"]) store.run("INSERT INTO hook(id, url, types, whole, state, by_whom, made) VALUES(?, 'https://a.example', '[]', 0, 'on', 'anna', 1)", id)
    for (const id of ["p1", "p2"]) store.run("INSERT INTO proof(id, person, kind, name, data, made) VALUES(?, 'anna', 'word', 'w', 'd', 1)", id)
    store.run("INSERT INTO allowed VALUES('kept', 'same', ?, 'a')", Date.now() + DAY)
    return Object.fromEntries(["kept", "ended", "off", "less", "rekeyed"].map(name => [name, all.key(all.make({ kind: "script", name, person: anna, grant: grant("owner") }).id)]))
  }) as Record<string, string>
  backUp()
  const fresh = programs(now, (all, store) => {
    all.stop("ended", true); all.stop("off", false); all.change("less", grant("viewer"))
    store.run("DELETE FROM hook WHERE id='h2'"); store.run("DELETE FROM proof WHERE id='p2'")
    store.run("UPDATE hook SET state='off' WHERE id='h1'")
    return all.key("rekeyed")
  })
  record(now, book => book.firstOwner("Anna")); record(then, book => book.firstOwner("Anna"))
  signOut(then, now)
  programs(then, (all, store) => {
    const may = (name: string) => { const found = all.byToken(keys[name]!); return found ? all.get(found.id)!.state : null }
    expect({ kept: may("kept"), ended: may("ended"), off: may("off"), rekeyed: may("rekeyed"), fresh: all.byToken(fresh), role: all.get("less")!.grant.role }).toEqual({ kept: "on", ended: null, off: "off", rekeyed: null, fresh: null, role: "viewer" })
    expect([store.all("SELECT id, state FROM hook"), store.all("SELECT id FROM proof"), store.all("SELECT * FROM allowed")]).toEqual([[{ id: "h1", state: "off" }], [{ id: "p1" }], []])
  })
})

test("without a record that knows those devices, nobody and no program gets in", () => {
  for (const kind of ["none", "damaged", "of another factory"]) {
    for (const folder of [now, then]) { rmSync(folder, { recursive: true, force: true }); mkdirSync(folder) }
    const token = record(then, book => device(book, book.firstOwner("Anna").person.id, "Phone").token), key = programs(then, all => all.key(all.make({ kind: "script", name: "one", person: { id: "anna", name: "Anna", role: "owner" } as never, grant: grant("owner") }).id))
    if (kind === "damaged") for (const name of ["control.db", "api.db"]) writeFileSync(join(now, name), "this is no database ".repeat(400))
    if (kind === "of another factory") { record(now, book => device(book, book.firstOwner("Anna").person.id, "Other")); programs(now, () => {}) }
    expect([kind, signOut(then, now), getsIn(token), programs(then, all => all.byToken(key))]).toEqual([kind, "everyone", false, null])
  }
})

type Inlets = ReturnType<typeof openInlets>
/** The addresses for reports of a data folder, with the file that their keys lie in. */
const inlets = <T>(folder: string, does: (call: (name: keyof Inlets["handlers"], input: object) => Promise<any>, send: (id: string, key: string) => Promise<number>, db: ReturnType<typeof openServiceDb>) => T): T => {
  const db = openServiceDb(join(folder, "service.db")), all = openInlets({ db, now: Date.now, secrets: secretsIn(join(folder, "api.secrets.json"), { hide() {} }), project() {}, takes: () => true, address: () => null, here: () => "http://127.0.0.1:1", log() {}, loop: { put: () => ({ taken: true, is: "new", number: 1 }), once: (_: string, __: string, work: () => void) => { work(); return { first: true } }, get: () => null } as never })
  const call = async (name: keyof Inlets["handlers"], input: object) => { const said = await (all.handlers as any)[name].run({ project: "shop", ...input }, {}); return said.data ?? said }
  return does(call, async (id, key) => (await all.fetch(new Request(`http://a/in/${id}`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: "title=x" }), `/in/${id}`)).status, db)
}

test("an address for reports that was closed stays closed, and a key that was renewed since opens nothing again", async () => {
  const make = (name: string) => inlets(now, async call => { const { inlet, secret } = await call("inlets.create", { name }); return { id: inlet.id as string, key: secret as string } })
  const [kept, closed, renewed] = [await make("kept"), await make("closed"), await make("renewed")]
  record(now, book => book.firstOwner("Anna"))
  inlets(now, (_, __, db) => { const github = openGitHubStore(db); void github; for (const place of ["one", "two"]) db.query("INSERT INTO github_link(project, tracker, place, name, owner, url, public, key, too_much, salt, made, by_id, by_name) VALUES(?, 'github', ?, 'a', 'a', 'u', 0, 'k', 'x', 's', 1, 'anna', 'Anna')").run(place, place); db.close() })
  backUp()
  const fresh = await inlets(now, async (call, _, db) => {
    await call("inlets.remove", { inlet: closed.id })
    const { secret } = await call("inlets.renew", { inlet: renewed.id })
    db.query("UPDATE inlet SET before_until = 1 WHERE id = ?").run(renewed.id)
    db.query("UPDATE github_link SET ended = 1 WHERE project = 'two'").run()
    db.close()
    return secret as string
  })
  signOut(then, now)
  expect(await inlets(then, async (_, send) => [await send(kept.id, kept.key), await send(closed.id, closed.key), await send(renewed.id, renewed.key), await send(renewed.id, fresh)])).toEqual([202, 401, 401, 202])
  expect(inlets(then, (_, __, db) => db.query("SELECT project FROM github_link WHERE ended IS NULL").all())).toEqual([{ project: "one" }])
  // On another machine nobody knows what became of them.
  rmSync(now, { recursive: true }); mkdirSync(now)
  signOut(then, now)
  expect([await inlets(then, async (_, send) => await send(kept.id, kept.key)), JSON.parse(readFileSync(join(then, "api.secrets.json"), "utf8"))]).toEqual([401, {}])
})

test("every place that keeps the digest of a secret is one that is looked after here", async () => {
  const found = [["control.db", openStore(":memory:").sql], ["api.db", openApiStore(":memory:")]] as const
  const tables = found.flatMap(([file, sql]) => (sql.all("SELECT m.name AS name FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type='table' AND c.name IN ('hash', 'secret')") as { name: string }[]).map(({ name }) => `${file} ${name}`))
  expect(tables.sort()).toEqual(["api.db sign", "control.db invite", "control.db pairing", "control.db share", "control.db token"])
  // service.db is opened by several parts, each with its own tables. These are the ones that let something in or send something out, or whose names sound like it.
  const service = openServiceDb(":memory:")
  openTables(service); openGitHubStore(service)
  openInlets({ db: service } as never)
  expect((service.query("SELECT DISTINCT m.name AS name FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type='table' AND c.name IN ('hash', 'secret', 'token', 'key', 'theirs', 'salt') ORDER BY 1").all() as { name: string }[]).map(({ name }) => name)).toEqual(["github_link", "inlet", "report"])
  // And who writes keys into api.secrets.json: a third one needs its line in sign-ins.ts too.
  const writers = ["api", "server", "extend"].flatMap(part => [...new Bun.Glob(`${part}/src/**/*.ts`).scanSync(join(import.meta.dir, "../../.."))]).filter(file => /\bsecrets\.set\(/.test(readFileSync(join(import.meta.dir, "../../..", file), "utf8")))
  expect(writers.sort()).toEqual(["api/src/webhooks.ts", "server/src/loop/inlets.ts"])
})
