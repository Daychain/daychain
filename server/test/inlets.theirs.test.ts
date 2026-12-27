// The key that another service made for itself is needed as it is, to check what that service signs. So it is kept sealed: in no file of the factory and in
// no copy of it as it was given. Through the real api/, with a real copy of the data folder, put back as linux/src/restore does it.

import { afterAll, expect, test } from "bun:test"
import { createHmac, randomBytes } from "node:crypto"
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createApi } from "../../api/src/index"
import { pack } from "../../linux/src/backup/pack"
import { build } from "../../linux/src/restore/build"
import { signOut } from "../../linux/src/restore/sign-ins"
import { removeTempDirs, tempDir } from "./helpers"
import { type Harness, harness, running, sayYes } from "./service.harness"

const all: Harness[] = []
let sent = 0
afterAll(async () => { for (const it of all) await it.service.stop(); removeTempDirs() })

/** A factory with the real api/. `home`: the data folder that it starts on. Left out: a new one with one project. */
async function factory(home?: string): Promise<{ it: Harness; project: string }> {
  const it = harness(home ? { home, createApi } : { settings: { name: "Garden shop" } })
  all.push(it)
  await it.service.up
  if (home) return { it, project: "" }
  // The project is made with the stand-in for api/, because the harness looks for the end of its job in the service.
  const project = await running(it)
  await again(it)
  return { it, project }
}
const again = (it: Harness, env: Record<string, string> = {}): Promise<void> => it.again({ createApi, env: { ...it.env, ...env } })
const standards = (): string => `whsec_${randomBytes(32).toString("base64")}`
const sentrys = (): string => randomBytes(32).toString("hex")

/**
 * A call as a person of the app makes it, with their word where one is asked for, so that everything is written that api/ writes down about a request
 * that waited for a person.
 */
async function asked(it: Harness, path: string, body: object): Promise<void> {
  const file = join(it.root, "here.token")
  it.service.people.signInHere(file, "on")
  const token = readFileSync(file, "utf8").trim()
  const call = async (method: "GET" | "POST", path: string, o: { body?: object } = {}) => {
    const answer = await fetch(`${it.service.url}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(method === "POST" && { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }) }, ...(method === "POST" && { body: JSON.stringify(o.body ?? {}) }) })
    return { status: answer.status, body: await answer.json() as any }
  }
  const said = await call("POST", path, { body })
  if (said.status !== 202) throw new Error(`${path}: ${said.status} ${JSON.stringify(said.body)}`)
  await sayYes(call, { error: `daychain confirm ${said.body.code}` })
}
async function create(it: Harness, project: string, form: "standard" | "sentry", theirs: string): Promise<string> {
  const name = `Errors ${++sent}, ${form}`
  await asked(it, `/projects/${project}/inlets`, { name, form, theirs })
  return (await it.call("inlets.list", { project })).items.find(inlet => inlet.name === name)!.id
}
const renew = (it: Harness, project: string, inlet: string, theirs: string) => asked(it, `/projects/${project}/inlets/${inlet}/renew`, { theirs })

/** What the other service sends, signed with its key. Gives the status. */
async function send(it: Harness, inlet: string, form: "standard" | "sentry", key: string): Promise<number> {
  const body = JSON.stringify({ title: `The shop does not answer, ${++sent}` }), id = `msg_${crypto.randomUUID()}`, at = String(Math.floor(Date.now() / 1_000))
  const signed: Record<string, string> = form === "standard"
    ? { "webhook-id": id, "webhook-timestamp": at, "webhook-signature": `v1,${createHmac("sha256", Buffer.from(key.slice("whsec_".length), "base64")).update(`${id}.${at}.${body}`).digest("base64")}` }
    : { "sentry-hook-signature": createHmac("sha256", key).update(body).digest("hex") }
  return (await fetch(`${it.service.url}/in/${inlet}`, { method: "POST", headers: { "content-type": "application/json", ...signed }, body })).status
}

/** The key in the ways in which it could lie in a file. */
const forms = (key: string): Buffer[] => (key.startsWith("whsec_") ? [Buffer.from(key.slice(6)), Buffer.from(key.slice(6), "base64")] : [Buffer.from(key), Buffer.from(key, "hex")])
/** Which files under this folder have one of these keys in them. */
function holding(folder: string, ...keys: string[]): string[] {
  const looked = keys.flatMap(forms)
  return [...new Bun.Glob("**/*").scanSync({ cwd: folder, dot: true, onlyFiles: true })].filter(name => { const bytes = readFileSync(join(folder, name)); return looked.some(key => bytes.includes(key)) }).sort()
}
/** A copy of the whole factory, as backups:create sends it, in one file. */
function copy(it: Harness): { folder: string; parcel: string } {
  const folder = tempDir(), parcel = join(folder, "parcel"), to = openSync(parcel, "w")
  try { pack(it.home, join(folder, "staging"), to) } finally { closeSync(to) }
  return { folder, parcel }
}
/** Puts the copy back beside `present`, as a restore does, and starts a factory on it. */
async function restored(parcel: string, present: string): Promise<Harness> {
  const folder = join(tempDir(), "data")
  await build(Bun.file(parcel).stream() as unknown as AsyncIterable<Uint8Array>, folder, present)
  signOut(folder, present)
  return (await factory(folder)).it
}
const kept = (it: Harness): Record<string, string> => JSON.parse(readFileSync(join(it.home, "api.secrets.json"), "utf8"))
const troubles = async (it: Harness) => (await it.call("trouble.list", {})).items.filter(({ id }) => id.startsWith("inlet-key:"))
const says = async (it: Harness, project: string, inlet: string) => (await it.call("inlets.deliveries", { project, inlet })).items.map(item => item.says)

test("the key of another service lies in no file of the factory and in no copy, and its signatures are checked after a restart, a renewal and a restore", async () => {
  const { it, project } = await factory(), [first, second, third] = [standards(), sentrys(), standards()]
  const one = await create(it, project, "standard", first), two = await create(it, project, "sentry", second)

  expect(holding(it.home, first, second)).toEqual([])
  expect([await send(it, one, "standard", first), await send(it, two, "sentry", second), await send(it, one, "standard", third), await send(it, two, "sentry", first)]).toEqual([202, 202, 401, 401])
  expect(holding(it.home, first, second)).toEqual([])

  const { folder, parcel } = copy(it)
  expect(holding(folder, first, second)).toEqual([])
  // Neither is what would open it.
  expect(readFileSync(parcel).includes(readFileSync(join(it.home, "vault/vault.key")))).toBe(false)

  await again(it)
  expect([await send(it, one, "standard", first), await send(it, two, "sentry", second)]).toEqual([202, 202])

  const before = kept(it)[`inlet/${one}/theirs`]!
  await renew(it, project, one, third)
  expect([await send(it, one, "standard", third), await send(it, one, "standard", first)]).toEqual([202, 401])
  expect(JSON.stringify(kept(it))).not.toContain(before)
  expect(holding(it.home, first, second, third)).toEqual([])

  await it.call("inlets.remove", { project, inlet: two })
  expect(Object.keys(kept(it)).filter(name => name.startsWith(`inlet/${two}`))).toEqual([])
  expect(await troubles(it)).toEqual([])

  // Put back on this computer, where the key of the vault stays.
  const here = await restored(parcel, it.home)
  expect([await send(here, one, "standard", third), await send(here, two, "sentry", second), await troubles(here)]).toEqual([202, 401, []])
  expect(holding(here.home, first, second, third)).toEqual([])
}, 90_000)

test("a key that lies in the file as it was given is sealed at the next start, and a copy of before asks the owner for it again", async () => {
  const { it, project } = await factory(), key = sentrys(), one = await create(it, project, "sentry", key)
  await it.service.stop()
  // As a factory of before has it: the key as it is, and no vault, because nobody had stored a secret.
  writeFileSync(join(it.home, "api.secrets.json"), JSON.stringify({ [`inlet/${one}/theirs`]: key }), { mode: 0o600 })
  rmSync(join(it.home, "vault"), { recursive: true, force: true })
  expect(holding(it.home, key)).toEqual(["api.secrets.json"])
  const { parcel } = copy(it)

  await again(it)
  expect(holding(it.home, key)).toEqual([])
  expect(Object.keys(kept(it))).toEqual([`inlet/${one}/theirs`])
  expect([await send(it, one, "sentry", key), await troubles(it)]).toEqual([202, []])
  await again(it)
  expect([await send(it, one, "sentry", key), holding(it.home, key)]).toEqual([202, []])

  // That copy has no vault, so a restore brings no key of one along (linux/src/restore/of-server.ts).
  const here = await restored(parcel, it.home)
  expect(holding(here.home, key)).toEqual([])
  expect(await troubles(here)).toMatchObject([{ id: `inlet-key:${one}`, what: expect.stringContaining("sentry"), fix: expect.stringContaining(`daychain inlets:renew ${one} --theirs`), fixes: "person" }])
  expect(await send(here, one, "sentry", key)).toBe(401)
  expect(await says(here, project, one)).toEqual([expect.stringContaining("gives the key again")])
  await renew(here, project, one, key)
  expect([await send(here, one, "sentry", key), await troubles(here), holding(here.home, key)]).toEqual([202, [], []])

  // On another computer a restore closes every address, as it did before: nothing is left there to give a key for.
  const there = await restored(parcel, tempDir())
  expect([(await there.call("inlets.list", { project })).items, holding(there.home, key), await troubles(there)]).toEqual([[], [], []])
}, 90_000)

test("the key of the vault moves to where the server gives it, and the key of the other service goes along", async () => {
  const { it, project } = await factory(), key = standards(), one = await create(it, project, "standard", key)
  const given = tempDir()
  writeFileSync(join(given, "vault.key"), randomBytes(32), { mode: 0o600 })
  await again(it, { CREDENTIALS_DIRECTORY: given })
  // The vault has let go of the key from before, so what was not sealed with the new one by then would be closed for good.
  expect(existsSync(join(it.home, "vault/vault.key"))).toBe(false)
  expect([await send(it, one, "standard", key), await troubles(it), holding(it.home, key)]).toEqual([202, [], []])
  await again(it, { CREDENTIALS_DIRECTORY: given })
  expect([await send(it, one, "standard", key), await troubles(it)]).toEqual([202, []])
}, 90_000)

test("without what opens it the factory says so, and the recovery word leaves a key that was given since as it works", async () => {
  const { it, project } = await factory(), [first, second] = [standards(), standards()]
  const one = await create(it, project, "standard", first), two = await create(it, project, "standard", second)
  const { word } = await it.call("backups.set_word", {}) as { word: string }
  // As when the folder is carried to another computer by hand.
  await it.service.stop()
  rmSync(join(it.home, "vault/vault.key"))
  await again(it)
  expect((await troubles(it)).map(({ id }) => id).sort()).toEqual([`inlet-key:${one}`, `inlet-key:${two}`].sort())
  const third = standards()
  await renew(it, project, two, third)
  expect([await send(it, one, "standard", first), await send(it, two, "standard", third)]).toEqual([401, 202])
  await it.call("backups.open_keys", { word })
  expect([await send(it, one, "standard", first), await send(it, two, "standard", third), await troubles(it)]).toEqual([202, 202, []])
  await again(it)
  expect([await send(it, one, "standard", first), await send(it, two, "standard", third), await troubles(it), holding(it.home, first, second, third)]).toEqual([202, 202, [], []])
}, 90_000)
