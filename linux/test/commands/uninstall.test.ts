import { afterEach, expect, setDefaultTimeout, test } from "bun:test"
import { lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { poolOf } from "../../../server/src/engines/index"
import { listFor } from "../../src/bridge/door"
import { places, type ServerPrints } from "../../src/contract"
import { install } from "../../src/install"
import { status } from "../../src/status"
import { uninstall } from "../../src/uninstall"
import { serviceFiles } from "../../src/unit"
import { context } from "../server/context"
import { change, finished, known, newServer, removeServer, result, standIn } from "../server/stand-in"

setDefaultTimeout(90_000)
let servers: string[] = []
const server = () => { const root = newServer(); servers.push(root); return root }
afterEach(async () => { for (const root of servers) await removeServer(root); servers = [] })

const put = async (root: string, factory = "main") => expect((await install(() => standIn(root), () => finished(root)).run(context({ yes: true, factory, options: { memory: "2" } }))).code ?? 0).toBe(0)
const run = async (root: string, given: Parameters<typeof context>[0] = {}) => {
  const person = context(given), { code = 0, data } = await uninstall(() => standIn(root)).run(person)
  return { code, data: data as ServerPrints["server:uninstall"] & { error?: string }, said: person.said() }
}
const DELETE = { options: { "delete-data": true } }
const there = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false }) !== undefined
const secret = (root: string, short = "main") => writeFileSync(join(places(short, root).settings, "secrets/GATEWAY_KEY"), "not-a-real-key")
const owners = (root: string) => (JSON.parse(readFileSync(join(places("main", root).data, "live/record.json"), "utf8")) as { owners: unknown[] }).owners
/** A server on which nothing of Daychain ever was. */
const fresh = () => result(server())
const copy = (root: string, id: string, factory: string): string => {
  const folder = join(places("main", root).backups, id)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, "manifest.json"), JSON.stringify({ v: 1, factory, made: 1, version: "0.1.0", secrets: [], files: {} }))
  return folder
}

test("it shows what it takes away and what it keeps, and only looks until the yes", async () => {
  const root = server(), where = places("main", root)
  await put(root)
  const before = result(root)
  for (const [given, code] of [[{}, 3], [{ json: true }, 3], [{ typed: "no" }, 1]] as const) {
    const one = await run(root, given)
    expect([given, one.code, one.data.done]).toEqual([given, code, false])
    expect(one.data.will.length).toBeGreaterThan(3)
    expect(one.data.keeps.join("\n")).toContain(where.data)
    expect(result(root)).toBe(before)
  }
  expect((await run(root)).said).toContain("Nothing was changed. Add --yes to go ahead.")
  expect(await listFor(root, () => true)).toEqual([{ short: "main", name: "build-01", can: "open" }])
})

test("the services and the program go, and the data stays and is said where", async () => {
  const root = server(), where = places("main", root)
  await put(root)
  secret(root)
  const kept = copy(root, "2027-01-02-030405", "main"), { code, data, said } = await run(root, { yes: true })
  expect([code, data.done]).toEqual([0, true])
  expect(known(root).enabled).toEqual([])
  expect(await listFor(root, () => true)).toEqual([])
  for (const gone of [where.program, where.card, where.command, where.onPath, ...serviceFiles.map(({ path }) => join(root, path))]) expect([gone, there(gone)]).toEqual([gone, false])
  for (const stays of [join(where.data, "live/record.json"), join(where.settings, "secrets/GATEWAY_KEY"), kept]) expect([stays, there(stays)]).toEqual([stays, true])
  expect(known(root).users["daychain-main"]).toBeDefined()
  for (const words of [where.data, where.backups, "GATEWAY_KEY", "--delete-data", "server:install --factory main"]) expect(said).toContain(words)
  expect(said).not.toContain("not-a-real-key")
  // It is not taken for a setup that broke off.
  expect((await status(() => standIn(root)).run(context())).data).toMatchObject({ factories: [], unfinished: [] })

  // A second time there is nothing left to do.
  const after = result(root), again = await run(root, { yes: true })
  expect([again.code, again.data.will, result(root)]).toEqual([0, [], after])
  expect(again.said).toContain(where.data)

  // Set up again, it goes on with what was there.
  await put(root)
  expect(owners(root)).toHaveLength(1)
  expect((await status(() => standIn(root)).run(context())).data).toMatchObject({ factories: [{ short: "main", service: "running" }], unfinished: [] })
})

test("on a server without Daychain it says so and does nothing", async () => {
  const root = server(), before = result(root), { code, data, said } = await run(root)
  expect([code, data.factory, data.will, data.done]).toEqual([0, null, [], true])
  expect(said).toContain("There is nothing of Daychain to take away on this server.")
  expect(result(root)).toBe(before)
})

test("data goes only when its own option asks for it and the short name is typed", async () => {
  const root = server(), where = places("main", root)
  await put(root)
  secret(root)
  const own = copy(root, "2027-01-02-030405", "main"), others = copy(root, "2027-01-02-030406", "acme"), before = result(root)
  // No program can say it for a person, and --yes does not either.
  for (const given of [{ yes: true }, { yes: true, json: true }]) expect((await run(root, { ...given, ...DELETE })).code).toBe(3)
  for (const typed of ["yes", "Main", ""]) expect([typed, (await run(root, { yes: true, typed, ...DELETE })).code]).toEqual([typed, 1])
  expect(result(root)).toBe(before)

  const { code, said } = await run(root, { typed: "main", ...DELETE })
  expect(code).toBe(0)
  expect(said).toContain("cannot be undone")
  for (const gone of [where.data, where.settings, own, where.admin]) expect([gone, there(gone)]).toEqual([gone, false])
  // Copies of another factory on the same disk are that one's.
  expect(there(others)).toBe(true)
  expect([known(root).users["daychain-main"], known(root).groups.includes("daychain-main"), known(root).users["anna"]!.groups]).toEqual([undefined, false, ["sudo"]])

  rmSync(others, { recursive: true })
  expect((await run(root, { yes: true })).code).toBe(0)
  expect(result(root)).toBe(fresh())
})

test("data that was kept can be deleted later", async () => {
  const root = server()
  await put(root)
  expect((await run(root, { yes: true })).code).toBe(0)
  const later = await run(root, { typed: "main", ...DELETE })
  expect(later.code).toBe(0)
  // Off the list it is already, so the plan does not say that again.
  expect(later.data.will.join("\n")).not.toContain("off the list")
  expect(result(root)).toBe(fresh())
})

test("one of two factories goes, and the other stays as it was", async () => {
  const root = server()
  await put(root, "acme")
  await put(root, "beta")
  const two = await run(root, { yes: true })
  expect(two.code).toBe(2)
  expect(two.said).toContain("acme, beta")
  expect((await run(root, { yes: true, factory: "gamma" })).code).toBe(2)
  expect((await run(root, { yes: true, factory: "acme" })).code).toBe(0)
  expect(await listFor(root, () => true)).toEqual([{ short: "beta", name: "build-01", can: "open" }])
  expect(known(root).enabled).toEqual(["daychaind@beta.service", "daychain-settle@beta.service"])
  for (const stays of [places("beta", root).command, places("beta", root).onPath, ...serviceFiles.map(({ path }) => join(root, path))]) expect([stays, there(stays)]).toEqual([stays, true])
  // With one that is set up, that one is meant. With none, and the data of two, it has to be said.
  expect((await run(root, { yes: true })).data.factory).toBe("beta")
  expect((await run(root, { yes: true })).code).toBe(2)
  for (const factory of ["acme", "beta"]) expect((await run(root, { typed: factory, factory, ...DELETE })).code).toBe(0)
  expect(result(root)).toBe(fresh())
})

test("the sealed computers that it left in Docker go, and nobody else's", async () => {
  const root = server(), pool = poolOf(join(places("main", root).data, "live"))
  await put(root)
  change(root, (at) => { at.volumes = { "daychain-0123456789ab": { "dev.daychain.pool": pool }, "daychain-ba9876543210": { "dev.daychain.pool": "service-fe2a9be105" } } })
  expect((await run(root, { yes: true })).code).toBe(0)
  expect(Object.keys(known(root).volumes!)).toEqual(["daychain-ba9876543210"])
  expect(known(root).asked).toContain("docker rm --force --volumes daychain-0123456789ab daychain-0123456789ab-disk daychain-0123456789ab-copy")
  expect(known(root).asked.join()).not.toContain("ba9876543210")
})

test("the key of the vault stays with the data and goes with it, and the file that hands it to the service goes with the service", async () => {
  const root = server(), where = places("main", root)
  await put(root)
  mkdirSync(dirname(where.keyDropIn), { recursive: true })
  writeFileSync(where.keyDropIn, "[Service]\n")
  writeFileSync(where.vaultKey, "not-a-real-key")
  const kept = await run(root, { yes: true })
  expect(kept.code).toBe(0)
  expect([there(where.vaultKey), there(where.keyDropIn), there(dirname(where.keyDropIn))]).toEqual([true, false, false])
  expect(kept.data.keeps.join("\n")).toContain(where.vaultKey)
  expect((await run(root, { typed: "main", ...DELETE })).code).toBe(0)
  expect(there(where.vaultKey)).toBe(false)
  expect(result(root)).toBe(fresh())
})

test("a Docker that does not answer does not stop it, and it is said", async () => {
  const root = server()
  await put(root)
  change(root, (at) => { at.facts.dockerRuns = false })
  const { code, said } = await run(root, { yes: true })
  expect(code).toBe(0)
  expect(said).toContain("Docker did not answer")
})

// ── Interrupted ──────────────────────────────────────────────────────────────

const program = (name: string, ...words: string[]) => Bun.spawn([process.execPath, join(import.meta.dir, `../server/${name}-main.ts`), ...words], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { PATH: process.env["PATH"]!, TMPDIR: process.env["TMPDIR"] ?? "/tmp" } })
const ended = async (one: ReturnType<typeof program>) => ({ code: await one.exited, ...JSON.parse(await new Response(one.stdout).text()) as { changed: number; error?: string } })
/** Does `one` for every number up to `last`, four at a time. */
async function each(last: number, one: (point: number) => Promise<void>): Promise<void> {
  const points = Array.from({ length: last }, (_, i) => i + 1)
  const worker = async () => { for (let point = points.shift(); point !== undefined; point = points.shift()) await one(point) }
  const all = await Promise.allSettled([1, 2, 3, 4].map(() => worker().catch((error) => { points.length = 0; throw error })))
  for (const it of all) if (it.status === "rejected") throw it.reason
}

test("of a setup that broke off at any point, everything goes", async () => {
  const wanted = fresh(), whole = server(), { changed } = await ended(program("install", whole, "0"))
  await each(changed, async (point) => {
    const root = newServer()
    try {
      const cut = program("install", root, String(point))
      await cut.exited
      expect([point, cut.signalCode]).toEqual([point, "SIGKILL"])
      const { code, data } = await run(root, { yes: true, typed: "main", ...DELETE })
      expect([point, code, data.error]).toEqual([point, 0, undefined])
      expect([point, result(root)]).toEqual([point, wanted])
    } finally { await removeServer(root) }
  })
}, 600_000)

test("a removal that broke off at any point is ended by the same command", async () => {
  for (const data of ["keep", "delete"]) {
    const prepare = async (root: string) => { await put(root); secret(root) }
    const whole = server()
    await prepare(whole)
    const { changed, code } = await ended(program("uninstall", whole, "0", data)), wanted = result(whole)
    expect([data, code]).toEqual([data, 0])
    await each(changed, async (point) => {
      const root = newServer()
      try {
        await prepare(root)
        const cut = program("uninstall", root, String(point), data)
        await cut.exited
        expect([data, point, cut.signalCode]).toEqual([data, point, "SIGKILL"])
        const again = await ended(program("uninstall", root, "0", data))
        expect([data, point, again.code, again.error]).toEqual([data, point, 0, undefined])
        expect([data, point, result(root)]).toEqual([data, point, wanted])
      } finally { await removeServer(root) }
    })
  }
}, 600_000)
