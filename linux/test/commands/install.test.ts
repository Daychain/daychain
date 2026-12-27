import { afterEach, expect, test } from "bun:test"
import { existsSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type InstallPlan, places } from "../../src/contract"
import { install } from "../../src/install"
import { logs } from "../../src/logs"
import { status } from "../../src/status"
import { listFor } from "../../src/bridge/door"
import { context } from "../server/context"
import { change, type Facts, finished, known, newServer, removeServer, result, standIn, unitNow } from "../server/stand-in"

let servers: string[] = []
const server = (...facts: Parameters<typeof newServer>) => { const root = newServer(...facts); servers.push(root); return root }
afterEach(async () => { for (const root of servers) await removeServer(root); servers = [] })
const run = async (root: string, given: Parameters<typeof context>[0], administrator = true) => {
  const person = context(given), { code = 0, data } = await install(() => standIn(root, administrator), () => finished(root)).run(person)
  return { code, data: data as InstallPlan & { error?: string }, said: person.said() }
}
const settings = (root: string, short: string) => JSON.parse(readFileSync(join(places(short, root).data, "live/config.json"), "utf8"))
const record = (root: string, short: string) => JSON.parse(readFileSync(join(places(short, root).data, "live/record.json"), "utf8")) as { owners: { name: string }[]; invites: object[] }

test("a whole installation: a factory that answers, a login that may reach it, and a code", async () => {
  const root = server(), { code, data, said } = await run(root, { yes: true, factory: "acme", options: { name: "Acme shop", zone: "Europe/Amsterdam", memory: "2" } })
  expect(code).toBe(0)
  expect(data.shown).toMatchObject({ person: "anna", newOwner: false, serverKeys: [{ type: "ssh-ed25519", fingerprint: "SHA256:xHGX/m1LywacnQzJ/9ZgdWO7LXgQvHIySDujLVkk9Gk" }] })
  expect(said).toContain(data.shown!.code)
  expect(said).toContain("SHA256:xHGX/m1LywacnQzJ/9ZgdWO7LXgQvHIySDujLVkk9Gk")
  expect(settings(root, "acme")).toEqual({ name: "Acme shop", door: "/run/daychain/acme/door.sock", admin: "/run/daychain/acme/admin.sock", port: null, localSignIn: false, zone: "Europe/Amsterdam", computersMb: 2048 })
  expect(known(root).users["anna"]!.groups).toContain("daychain-acme")
  expect(known(root).enabled).toEqual(["daychaind@acme.service", "daychain-settle@acme.service"])
  expect(await listFor(root, () => true)).toEqual([{ short: "acme", name: "Acme shop", can: "open" }])
})

test("the vault gets a key that only the server can open, and a factory from before gets it when the setup is run again", async () => {
  const root = server(), where = places("main", root), key = () => readFileSync(where.vaultKey, "utf8")
  expect((await run(root, { yes: true })).code).toBe(0)
  const first = key(), bytes = Buffer.from(first.trim().slice("standin:".length), "base64")
  expect([bytes.length, statSync(where.vaultKey).mode & 0o777]).toEqual([32, 0o600])
  expect(readFileSync(where.keyDropIn, "utf8")).toContain("LoadCredentialEncrypted=vault.key:/etc/daychain/%i/vault.key.cred\n")
  // The key was on the input of one program, and stands in no command line.
  expect(known(root).asked.filter(words => words.includes(bytes.toString("base64")) || words.includes(bytes.toString("hex")))).toEqual([])

  // As a factory from before: neither file. The setup makes both, and asks first. It starts again, to get the key.
  rmSync(where.vaultKey); rmSync(where.keyDropIn)
  const before = unitNow(root, "main")!.restarts
  expect((await run(root, {})).data.will).toEqual(["Make the key of its vault of secrets, which only this server can open, and give it to the service."])
  expect((await run(root, { yes: true })).code).toBe(0)
  expect([existsSync(where.vaultKey), existsSync(where.keyDropIn), unitNow(root, "main")!.restarts]).toEqual([true, true, before + 1])

  // Never a second key, whatever else is run again.
  const second = key()
  rmSync(where.keyDropIn)
  expect((await run(root, { yes: true })).code).toBe(0)
  expect(key()).toBe(second)
})

test("it only looks until the yes", async () => {
  const root = server(), before = result(root), { code, data, said } = await run(root, {})
  expect([code, data.shown]).toEqual([3, null])
  expect(data.will).toHaveLength(8)
  expect(said).toContain("Nothing was changed. Add --yes to go ahead.")
  expect(result(root)).toBe(before)
})

test("what is missing is named with the command that brings it, and stops everything", async () => {
  const cases: [Partial<Facts>, number, string, string | null][] = [
    [{ git: "2.39.5" }, 8e6, "git", "sudo apt-get update && sudo apt-get install git"],
    [{ git: null }, 8e6, "git", "sudo apt-get update && sudo apt-get install git"],
    [{ docker: null }, 8e6, "Docker", "sudo apt-get update && sudo apt-get install docker.io"],
    [{ dockerRuns: false }, 8e6, "Docker", "sudo systemctl enable --now docker"],
    [{ dockerRuns: "silent" }, 8e6, "Docker", "sudo systemctl restart docker"],
    [{ docker: "24.0.7" }, 8e6, "Docker", "sudo apt-get update && sudo apt-get install docker.io"],
    [{ systemd: "252" }, 8e6, "systemd", null],
    [{ arch: "riscv64" }, 8e6, "Processor", null],
    [{ freeMb: 9_000 }, 8e6, "Disk", "sudo du -xh --max-depth=2 / | sort -h | tail"],
    [{ freeMb: 20_000, totalMb: 400_000 }, 8e6, "Disk", "sudo du -xh --max-depth=2 / | sort -h | tail"],
    [{}, 2e6, "Memory", null],
  ]
  for (const [facts, memory, what, fix] of cases) {
    const root = server(facts, memory), before = result(root), { code, data, said } = await run(root, { yes: true })
    expect([what, code, data.checks.filter(({ ok, must }) => must && !ok).map((line) => [line.what, line.fix])]).toEqual([what, 1, [[what, fix]]])
    expect(said).toContain(`Missing: ${what}`)
    expect(result(root)).toBe(before)
  }
  const old = server()
  writeFileSync(join(old, "etc/os-release"), 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nID=debian\nVERSION_ID="12"\n')
  expect((await run(old, { yes: true })).said).toContain("Missing: System. Here: Debian GNU/Linux 12 (bookworm). Needed: Debian 13 or Ubuntu 24.04.")
})

test("called wrongly: 2, one sentence, nothing changed", async () => {
  const root = server(), before = result(root)
  for (const [given, says] of [
    [{ factory: "Acme" }, "short name"], [{ options: { zone: "Mars/Base" } }, "not a time zone"], [{ options: { zone: "+02:00" } }, "not a time zone"], [{ options: { memory: "lots" } }, "in GB"], [{ options: { memory: "60" } }, "Choose with --memory"],
    [{ options: { login: "nobody-here" } }, "no login nobody-here"], [{ options: { login: "-x" } }, "no login -x"], [{ options: { name: "a\nb" } }, "on one line"], [{ options: { owner: " " } }, "1 to 40 letters"],
  ] as const) {
    const { code, said } = await run(root, { yes: true, ...given })
    expect([given, code]).toEqual([given, 2])
    expect(said).toContain(says)
  }
  const { code, said } = await run(root, { yes: true }, false)
  expect([code, said.trim()]).toEqual([2, "This needs the administrator of the server. Type the same with sudo in front of it."])
  expect(result(root)).toBe(before)
})

test("a second factory shares nothing with the first, and gets what memory is left", async () => {
  const root = server()
  await run(root, { yes: true, factory: "acme", options: { memory: "2" } })
  expect((await run(root, { yes: true, factory: "beta" })).code).toBe(0)
  expect(settings(root, "beta").computersMb).toBeLessThanOrEqual(8_000_000 / 1024 * 0.6 - 2048)
  expect(known(root).users["anna"]!.groups).toEqual(["sudo", "daychain-acme", "daychain-beta"])
  const { code, said } = await run(root, { yes: true })
  expect([code, said.includes("acme, beta")]).toEqual([2, true])
  const full = await run(root, { yes: true, factory: "gamma" })
  expect([full.code, full.said.includes("not enough left for another factory")]).toEqual([1, true])
})

test("run again when all is done: nothing changes, and there is a new code for the same owner", async () => {
  const root = server(), first = await run(root, { yes: true, options: { owner: "Anna B" } }), before = result(root), unit = unitNow(root, "main")
  const { code, data, said } = await run(root, { env: { SUDO_USER: "root" } })
  expect([code, data.will, data.shown?.person]).toEqual([0, [], "Anna B"])
  expect(data.shown!.code).not.toBe(first.data.shown!.code)
  expect(said).toContain("is set up already")
  expect(result(root)).toBe(before)
  expect(unitNow(root, "main")).toEqual(unit)
  expect(record(root, "main").owners).toHaveLength(1)
})

test("other settings later: what others wrote stays, and the service starts again with them once its steps are done", async () => {
  const root = server()
  await run(root, { yes: true })
  const live = join(places("main", root).data, "live"), before = unitNow(root, "main")!
  writeFileSync(join(live, "config.json"), JSON.stringify({ ...settings(root, "main"), workstreams: ["shop"] }))
  writeFileSync(join(live, "wish-working.json"), "2")
  const again = run(root, { yes: true, options: { memory: "3.5" } })
  await Bun.sleep(400)
  expect(unitNow(root, "main")!.restarts).toBe(before.restarts)
  writeFileSync(join(live, "wish-working.json"), "0")
  const { code, data } = await again
  expect([code, data.will.length]).toEqual([0, 1])
  expect(settings(root, "main")).toMatchObject({ workstreams: ["shop"], computersMb: 3584 })
  expect(unitNow(root, "main")!.restarts).toBe(before.restarts + 1)
})

test("a service that does not come up: what it said, and 7 because it can be run again", async () => {
  const root = server()
  await run(root, { yes: true })
  await standIn(root).look(["systemctl", "stop", "daychaind@main.service"])
  const file = join(places("main", root).data, "live/record.json")
  writeFileSync(file, "{")
  const { code, data, said } = await run(root, { yes: true, options: { name: "Other" } })
  expect([code, data.shown]).toEqual([7, null])
  expect(said).toMatch(/The factory does not stay up\. It said: .+ It stopped halfway\. Put that right, then type the same command again\./s)
  writeFileSync(file, '{"owners":[],"invites":[],"audit":[]}')
  expect((await run(root, { yes: true })).code).toBe(0)
})

test("an older program does not take the place of a newer one, and a stranger's user is left alone", async () => {
  const root = server()
  await run(root, { yes: true })
  writeFileSync(join(places("main", root).command), `#!/bin/sh\necho '{"data":{"version":"0.2.0"}}'\n`)
  const older = await run(root, { yes: true, factory: "beta" })
  expect([older.code, older.said.includes("Use that one: sudo /opt/daychain/bin/daychain server:install")]).toEqual([2, true])
  const shadowed = server()
  writeFileSync(join(shadowed, "usr/local/bin/daychain"), "something else")
  expect(await run(shadowed, { yes: true })).toMatchObject({ code: 1, data: { error: expect.stringContaining("Move it away first") } })
  const other = server()
  change(other, (at) => { at.users["daychain-main"] = { home: "/home/someone", group: "x", groups: [] } })
  const taken = await run(other, { yes: true })
  expect([taken.code, taken.said.includes("that Daychain did not make")]).toEqual([2, true])
})

test("the server's own time zone is taken over, in whatever way it is written", async () => {
  for (const [target, zone] of [["/usr/share/zoneinfo/Europe/Amsterdam", "Europe/Amsterdam"], ["../usr/share/zoneinfo/posix/Asia/Kolkata", "Asia/Kolkata"], ["/usr/share/zoneinfo/Etc/GMT+5", "Etc/GMT+5"], ["/usr/share/zoneinfo/localtime", "UTC"], [null, "UTC"]] as const) {
    const root = server()
    rmSync(join(root, "etc/localtime"))
    if (target) symlinkSync(target, join(root, "etc/localtime"))
    expect((await run(root, {})).said).toContain(`follows the time zone ${zone}.`)
  }
})

test("a name that was changed in the app stays when the setup is run again", async () => {
  const root = server(), file = join(places("main", root).data, "live/config.json")
  await run(root, { yes: true, options: { name: "Before" } })
  writeFileSync(file, JSON.stringify({ ...settings(root, "main"), name: "From the app" }))
  await run(root, { yes: true, options: { memory: "2" } })
  expect(settings(root, "main")).toMatchObject({ name: "From the app", computersMb: 2048 })
  expect(await listFor(root, () => true)).toEqual([{ short: "main", name: "From the app", can: "open" }])
})

test("a card or a setup that is damaged: every command says what mends it, and that keeps the data", async () => {
  const root = server(), { card } = places("main", root), mends = "sudo daychain server:install --factory main"
  await run(root, { yes: true })
  const owners = record(root, "main").owners
  writeFileSync(card, "{")
  const person = context(), { data } = await status(() => standIn(root)).run(person)
  expect(data).toEqual({ factories: [], unfinished: ["main"] })
  expect(person.said()).toContain(mends)
  for (const factory of [undefined, "main"]) expect((await logs(() => standIn(root)).run(context(factory ? { factory } : {}))).data["error"]).toContain(mends)
  expect((await run(root, { yes: true, factory: "main" })).data.will).toHaveLength(1)
  expect([JSON.parse(readFileSync(card, "utf8")).short, record(root, "main").owners]).toEqual(["main", owners])
})

test("two at once on one server: the memory is given only once, and the second one hears why", async () => {
  const root = server()
  const both = await Promise.all(["acme", "beta"].map(short => said(start(root, 0, [`factory=${short}`, "memory=4"]))))
  expect(both.map(({ code }) => code).sort()).toEqual([0, 1])
  expect(both.find(({ code }) => code === 1)!.error).toMatch(/not enough left for another factory|less memory left than the plan says|Another factory is being set up/)
  const mb = ["acme", "beta"].flatMap(short => { try { return [settings(root, short).computersMb as number] } catch { return [] } })
  expect(mb).toEqual([4096])
})

test("what a factory's own user wrote about its memory takes nothing from another one", async () => {
  const root = server()
  await run(root, { yes: true, factory: "acme", options: { memory: "2" } })
  expect(await run(root, { yes: true, factory: "beta", options: { memory: "2" } })).toMatchObject({ code: 0 })
  for (const claim of [7_000, 1e9, -1, "much"]) {
    writeFileSync(join(places("beta", root).data, "live/config.json"), JSON.stringify({ ...settings(root, "beta"), computersMb: claim }))
    expect((await run(root, { factory: "acme" })).data.will).toEqual([])
  }
})

// ── Interrupted ──────────────────────────────────────────────────────────────

const start = (root: string, last: number, options: string[]) => Bun.spawn([process.execPath, join(import.meta.dir, "../server/install-main.ts"), root, String(last), ...options], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { PATH: process.env["PATH"]!, TMPDIR: process.env["TMPDIR"] ?? "/tmp" } })
const said = async (one: ReturnType<typeof start>) => ({ code: await one.exited, ...JSON.parse(await new Response(one.stdout).text()) as { changed: number; error?: string } })

/** Kills an installation before and after every single change it makes, and runs it again each time. */
async function killEverywhere(prepare: (root: string) => Promise<unknown>, options: string[], look: (root: string, point: number) => Promise<void> | void): Promise<number> {
  const whole = server()
  await prepare(whole)
  const { changed, code } = await said(start(whole, 0, options)), wanted = result(whole), points = Array.from({ length: changed }, (_, i) => i + 1)
  expect(code).toBe(0)
  const worker = async () => {
    for (let point = points.shift(); point !== undefined; point = points.shift()) {
      const root = newServer()
      try {
        await prepare(root)
        const kept = () => { try { return readFileSync(join(places("main", root).admin, "install.json"), "utf8") } catch { return null } }, before = kept(), cut = start(root, point, options)
        await cut.exited
        expect([point, cut.signalCode]).toEqual([point, "SIGKILL"])
        // What was chosen the first time is remembered from the first moment that anything was made.
        const again = await said(start(root, 0, kept() === before ? options : []))
        expect([point, again.code, again.error]).toEqual([point, 0, undefined])
        expect([point, result(root)]).toEqual([point, wanted])
        await look(root, point)
      } finally { await removeServer(root) }
    }
  }
  // When one fails, the others still finish what they began, so that no stand-in server is left running.
  const ended = await Promise.allSettled([1, 2, 3, 4].map(() => worker().catch((error) => { points.length = 0; throw error })))
  for (const one of ended) if (one.status === "rejected") throw one.reason
  return changed
}
const answers = async (root: string) => (await (await fetch("http://localhost/admin/state", { unix: join(places("main", root).run, "admin.sock") } as RequestInit)).json() as { name: string; owners: { name: string }[] })

test("a first installation, killed anywhere and run again, always ends the same", async () => {
  const points = await killEverywhere(async () => {}, ["name=Acme shop", "memory=2", "owner=Anna B"], async (root, point) => {
    const { name, owners } = await answers(root)
    expect([point, name, owners.map((one) => one.name)]).toEqual([point, "Acme shop", ["Anna B"]])
  })
  expect(points).toBeGreaterThan(60)
  console.log(`Killed at ${points} points.`)
}, 90_000)

test("a change of settings, killed anywhere and run again, always reaches the running service", async () => {
  const points = await killEverywhere((root) => run(root, { yes: true, options: { name: "Before" } }), ["name=After"], async (root, point) => expect([point, (await answers(root)).name]).toEqual([point, "After"]))
  console.log(`Killed at ${points} points.`)
}, 60_000)
