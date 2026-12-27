import { Database } from "bun:sqlite"
import { expect, setDefaultTimeout, test } from "bun:test"
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Manifest } from "../../src/backup/manifest"
import { createToken, startPairing } from "../../../server/src/auth"
import { openStore, type Store } from "../../../server/src/store"
import { privateFile } from "../../../vault/src/keyplace"
import { newKeyBytes, open, seal } from "../../../vault/src/sealed"
import { each, EVERY, pairs } from "./many"
import type { World } from "./world"

setDefaultTimeout(EVERY ? 900_000 : 90_000)
const git = (folder: string, ...words: string[]) => Bun.spawnSync(["git", "-C", folder, ...words]).stdout.toString().trim()
const link = (world: World) => readlinkSync(join(world.where.data, "live"))
const store = <T>(world: World, does: (store: Store) => T): T => { const db = openStore(join(world.live(), "control.db")); try { return does(db) } finally { db.close() } }

const codes = (folder: string): number => { const db = new Database(join(folder, "control.db")); try { return (db.query("SELECT count(*) AS n FROM pairing").get() as { n: number }).n } finally { db.close() } }

/** A factory with a backup, and work that came after it. */
async function ready(world: World): Promise<{ backup: string; then: number }> {
  await world.start()
  await world.until(state => state !== null)
  await world.works(42)
  const { code, data } = await world.command({ do: "backup" })
  expect(code).toBe(0)
  await world.works(10)
  return { backup: String(data["folder"]), then: world.data("engines/acme/engine.db", join(String(data["folder"]), "files")).steps.size }
}
/** The data of the backup and nothing else, and nobody works on it before an owner says so. */
async function restored(world: World, then: number): Promise<void> {
  const state = await world.until(state => state?.holds.includes("restored") ?? false)
  expect(state).toMatchObject({ version: "1.0.0", working: 0, holds: ["restored"] })
  expect(link(world)).toBe("data-2")
  await Bun.sleep(100)
  expect([world.data("engines/acme/engine.db").steps.size, world.data("second.db").steps.size - then < 2]).toEqual([then, true])
  expect(world.left()).toEqual([])
  rmSync(join(world.live(), "holds/restored"))
  await world.until(state => state?.holds.length === 0)
}
/** Everything as before, at work again, and no second data folder. */
async function asBefore(world: World): Promise<void> {
  await world.until(state => state !== null && state.holds.length === 0)
  await world.works()
  const done = world.done(), { steps } = world.data("engines/acme/engine.db")
  expect(done.filter(n => !steps.has(n))).toEqual([])
  expect(link(world)).toBe("data-1")
  expect(readdirSync(world.where.data).filter(name => name.startsWith("data-"))).toEqual(["data-1"])
  expect(world.left()).toEqual([])
}

const FORWARD = ["journal", "named", "stopped", "signed out", "switched", "started", "came up", "journal: after"], CLOSE = ["released", "service as before", "journal gone", "tidied"]
const isAfter = (step: string) => step === "journal: after" || CLOSE.includes(step)

test("a backup comes back beside the present data, on hold", async () => {
  await each([null], async (_, world) => {
    const { backup, then } = await ready(world), shop = join(world.live(), "projects/shop")
    // What somebody changed and did not commit is in the next backup.
    writeFileSync(join(shop, "shop.txt"), "changed\n")
    writeFileSync(join(shop, "new.txt"), "new\n")
    expect(git(shop, "status", "--porcelain")).toBe("M shop.txt\n?? new.txt")
    const second = await world.command({ do: "backup" }), { code, data, steps, said } = await world.command({ do: "restore", args: [backup.split("/").at(-1)!], yes: true })
    expect(second.code).toBe(0)
    expect(steps).toEqual([...FORWARD, ...CLOSE])
    expect({ code, data }).toMatchObject({ code: 0, data: { data: "data-2", keptBefore: "data-1", signedOut: "those-known-here", shown: null } })
    expect(said).toContain("until an owner presses Go on in the app.")
    // In a terminal of a server nobody is signed in yet, so the way there says how to sign in first.
    for (const step of ["sudo daychain server:invite --factory acme", "sudo daychain sign-in --at acme", "sudo daychain resume --at acme --lifts restored"]) expect(said).toContain(step)
    await restored(world, then)
    expect(git(join(world.live(), "projects/shop"), "status", "--porcelain")).toBe("")
    expect((await world.command({ do: "restore", args: [String(second.data["folder"])], yes: true })).data["data"]).toBe("data-3")
    const again = join(world.live(), "projects/shop")
    expect(git(again, "status", "--porcelain")).toBe("M shop.txt\n?? new.txt")
    expect(readFileSync(join(again, "shop.txt"), "utf8")).toBe("changed\n")
    expect(git(again, "symbolic-ref", "HEAD")).toBe("refs/heads/main")
    expect(git(again, "fsck")).toBe("")
  })
})

test("killed after every step, and what mends it killed twice more, it is all old or all from the backup", async () => {
  const cases = pairs([...FORWARD, ...CLOSE], first => (first === "journal gone" || first === "tidied" ? ["tidied"] : isAfter(first) ? CLOSE : ["undo: stopped", "undo: old one back", ...CLOSE]))
  await each(cases, async ({ first, second }, world, index) => {
    const { backup, then } = await ready(world)
    expect((await world.command({ do: "restore", args: [backup], yes: true, die: first })).killed).toBe(true)
    if (index % 2) { await world.reboot(); await Bun.sleep(100) }
    await world.command({ do: "settle", die: second })
    if (index % 3 === 0) await world.reboot()
    await world.command({ do: "settle", die: second })
    await world.command({ do: "settle" })
    if (isAfter(first)) return restored(world, then)
    await asBefore(world)
  })
})

test("the disk is full at any step", async () => {
  await each([...FORWARD, ...CLOSE], async (full, world) => {
    const { backup, then } = await ready(world), { code, said } = await world.command({ do: "restore", args: [backup], yes: true, full })
    if (isAfter(full)) {
      if (code !== 0) { expect(code).toBe(7); await world.command({ do: "settle" }) }
      return restored(world, then)
    }
    expect(said).toContain("The disk is full.")
    expect(code).toBe(6)
    await asBefore(world)
  })
})

test("who was signed out stays out, codes end, and without a record of that everybody signs in again", async () => {
  await each(["known", "record gone", "record damaged", "another server"] as const, async (kind, world) => {
    await world.start()
    await world.until(state => state !== null)
    await world.works(3)
    const [phone, laptop] = store(world, db => [createToken(db, { label: "Phone", role: "owner", user: "anna" }, Date.now()).info.id, createToken(db, { label: "Laptop", role: "owner", user: "anna" }, Date.now()).info.id])
    store(world, db => startPairing(db, "anna", Date.now()))
    const backup = String((await world.command({ do: "backup" })).data["folder"])
    store(world, db => db.revokeToken(phone))
    if (kind !== "known") {
      await world.stop()
      const file = join(world.live(), "control.db")
      for (const tail of ["-wal", "-shm", ""]) rmSync(file + tail, { force: true })
      if (kind === "record damaged") writeFileSync(file, "this is no database, but it is as long as one needs to be to look like something".repeat(100))
      if (kind === "another server") openStore(file).close()
    }
    const { code, data, said } = await world.command({ do: "restore", args: [backup], yes: true })
    expect({ kind, code, signedOut: data["signedOut"] }).toEqual({ kind, code: 0, signedOut: kind === "known" ? "those-known-here" : "everyone" })
    expect(store(world, db => db.tokens().filter(token => !token.revoked).map(token => token.id))).toEqual(kind === "known" ? [laptop] : [])
    expect(existsSync(join(world.live(), "holds/restored"))).toBe(true)
    expect([codes(join(backup, "files")), codes(world.live())]).toEqual([1, 0])
    if (kind !== "known") expect(said).toContain("every device has to sign in again")
  })
})

test("a backup that is not whole, not for here or too new changes nothing", async () => {
  await each([null], async (_, world) => {
    const { backup } = await ready(world), copies = join(world.root, "copies")
    const spoilt = (name: string, spoil: (folder: string) => void) => { const folder = join(copies, name); cpSync(backup, folder, { recursive: true }); spoil(folder); return folder }
    const listed = (folder: string, change: (list: Manifest) => void) => { const file = join(folder, "manifest.json"), list = JSON.parse(readFileSync(file, "utf8")) as Manifest; change(list); writeFileSync(file, JSON.stringify(list)) }
    const refused: [string, string][] = [
      [spoilt("no-list", folder => rmSync(join(folder, "manifest.json"))), "not a finished backup"],
      [spoilt("changed", folder => { const file = join(folder, "files/second.db"), bytes = readFileSync(file); bytes[5000] = bytes[5000]! ^ 1; chmodSync(file, 0o600); writeFileSync(file, bytes) }), "second.db in this backup is missing or was changed"],
      [spoilt("longer", folder => appendFileSync(join(folder, "files/config.json"), " ")), "config.json in this backup is missing or was changed"],
      [spoilt("missing", folder => rmSync(join(folder, "files/config.json"))), "config.json in this backup is missing or was changed"],
      [spoilt("linked", folder => { const file = join(folder, "files/config.json"); renameSync(file, join(folder, "aside")); symlinkSync("../aside", file) }), "config.json in this backup is missing or was changed"],
      [spoilt("leads-out", folder => listed(folder, list => { list.files["../../../../home/x"] = list.files["config.json"]! })), "cannot be read"],
      [spoilt("too-new", folder => listed(folder, list => { list.version = "1.0.1" })), "Update the factory first"],
      [spoilt("other", folder => listed(folder, list => { list.factory = "other" })), 'the factory "other"'],
      [join(copies, "nowhere"), "not a finished backup"],
    ]
    for (const [folder, why] of refused) {
      const { code, said, steps } = await world.command({ do: "restore", args: [folder], yes: true })
      expect({ folder, code, steps }).toEqual({ folder, code: 1, steps: [] })
      expect(said).toContain(why)
    }
    expect((await world.command({ do: "restore", args: [backup], yes: true, free: 1000 })).said).toContain("not enough disk space")
    expect((await world.command({ do: "restore", args: [backup] })).code).toBe(3)
    expect(world.lines().filter(line => line.startsWith("start"))).toEqual(["start 1"])
    await asBefore(world)
  })
})

test("a backup of another server: how the factory lies here stays, what it is called comes with it, and what is missing is said", async () => {
  await each(["another server", "settings damaged here"], async (kind, world) => {
    const file = () => join(world.live(), "config.json"), here = { name: "Before", door: "/run/here", admin: "/run/here-admin", port: null, localSignIn: false, computersMb: 2_000, zone: "UTC" }, there = { name: "From there", door: "/run/there", admin: "/run/there-admin", port: 4400, localSignIn: true, computersMb: 64_000, zone: "Europe/Amsterdam", address: "https://there.example", workstreams: ["shop"] }
    mkdirSync(join(world.where.settings, "secrets"))
    for (const name of ["GATEWAY_KEY", "SHOP_KEY"]) writeFileSync(join(world.where.settings, "secrets", name), "made up")
    writeFileSync(file(), JSON.stringify(there))
    const { backup, then } = await ready(world)
    expect(readFileSync(join(backup, "manifest.json"), "utf8")).not.toContain("made up")
    rmSync(join(world.where.settings, "secrets/GATEWAY_KEY"))
    writeFileSync(file(), kind === "another server" ? JSON.stringify(here) : "{")
    const { code, data, said } = await world.command({ do: "restore", args: [backup], yes: true })
    expect({ code, missing: data["missing"] }).toEqual({ code: 0, missing: ["GATEWAY_KEY"] })
    expect(said).toContain("sudo daychain server:secret <name> --factory acme")
    const { address, ...rest } = there
    expect(JSON.parse(readFileSync(file(), "utf8"))).toEqual(kind === "another server" ? { ...rest, door: here.door, admin: here.admin, port: null, localSignIn: false, computersMb: 2_000 } : { ...rest, address })
    expect(JSON.parse(readFileSync(world.where.card, "utf8"))).toEqual({ v: 1, short: "acme", name: "From there", updating: false })
    await restored(world, then)
  })
})

test("the key of the vault is in no backup: here it stays, and elsewhere the restore says that the keys are lost", async () => {
  await each(["this server", "another server", "another server with a vault", "no vault"], async (kind, world) => {
    const vault = () => join(world.live(), "vault"), content = { version: 1 as const, secrets: [] }, key = newKeyBytes(), other = newKeyBytes()
    if (kind !== "no vault") {
      mkdirSync(vault())
      await privateFile(vault()).write(key)
      writeFileSync(join(vault(), "vault.sealed"), seal(content, key))
    }
    const { backup, then } = await ready(world), held = readdirSync(join(backup, "files"), { recursive: true, withFileTypes: true }).filter(item => item.isFile())
    expect(held.some(item => readFileSync(join(item.parentPath, item.name)).includes(key))).toBe(false)
    if (kind.startsWith("another")) rmSync(vault(), { recursive: true })
    if (kind === "another server with a vault") { mkdirSync(vault()); await privateFile(vault()).write(other); writeFileSync(join(vault(), "vault.sealed"), seal(content, other)) }
    const { code, data, said } = await world.command({ do: "restore", args: [backup], yes: true }), lost = kind.startsWith("another")
    expect([kind, code, data["keysLost"], said.includes("store them again in the app")]).toEqual([kind, 0, lost, lost])
    const now = kind === "no vault" ? null : await privateFile(vault()).read()
    if (kind === "this server") expect(open(readFileSync(join(vault(), "vault.sealed")), now!)).toEqual(content)
    // The key of this server stays, so that the vault can be filled again with it.
    if (kind === "another server with a vault") expect(now).toEqual(Buffer.from(other))
    await restored(world, then)
  })
})

test("a server that gets the key from systemd cannot try it on a copy: it says closed for another server's copy and for one from before the key", async () => {
  await each(["its own copy", "another server's copy", "a copy from before the key", "with a recovery word"], async (kind, world) => {
    const vault = () => join(world.live(), "vault"), content = { version: 1 as const, secrets: [] }
    mkdirSync(vault())
    writeFileSync(join(vault(), "vault.sealed"), seal(content, newKeyBytes()))
    if (kind === "with a recovery word") writeFileSync(join(vault(), "vault.word"), "{}")
    const made = () => { mkdirSync(world.where.settings, { recursive: true }); writeFileSync(world.where.vaultKey, "encrypted\n") }
    if (kind !== "a copy from before the key") made()
    const { backup, then } = await ready(world)
    if (kind === "a copy from before the key") { await Bun.sleep(20); made() }
    // Another server did not write the list of the copy.
    if (kind === "another server's copy" || kind === "with a recovery word") rmSync(join(backup, "manifest.closed"))
    const { code, data, said } = await world.command({ do: "restore", args: [backup], yes: true }), lost = kind !== "its own copy"
    expect([kind, code, data["keysLost"], said.includes("are closed on this server")]).toEqual([kind, 0, lost, lost])
    if (lost) expect([kind, said.includes("daychain backups:open-keys")]).toEqual([kind, kind === "with a recovery word"])
    await restored(world, then)
  })
})

test("Ctrl+C while the data is built changes nothing, and later it is finished", async () => {
  await each(["building", "later"], async (kind, world) => {
    // Enough that reading it takes a moment.
    await world.start()
    await world.until(state => state !== null)
    await world.works(5)
    writeFileSync(join(world.live(), "large.bin"), Buffer.alloc(150 * 1024 * 1024, 7))
    const backup = String((await world.command({ do: "backup" })).data["folder"]), restoring = world.begin({ do: "restore", args: [backup], yes: true })
    const out = new Response(restoring.stdout).text()
    if (kind === "building") while (!readdirSync(world.where.data).some(name => name.endsWith(".partial"))) await Bun.sleep(1)
    else while (!existsSync(join(world.where.admin, "update.json"))) await Bun.sleep(1)
    restoring.kill("SIGINT")
    const { code, said } = JSON.parse(await out)
    expect([kind, code, said.includes(kind === "building" ? "Stopped by you. Nothing was changed." : "This has to be finished now")]).toEqual([kind, kind === "building" ? 1 : 0, true])
    if (kind === "building") await asBefore(world)
    else expect(link(world)).toBe("data-2")
  })
})

test("a factory that would work on after a restore is taken back", async () => {
  await each([null], async (_, world) => {
    const { backup } = await ready(world)
    world.behaviour = { "1.0.0": { deaf: true } }
    const { code, said } = await world.command({ do: "restore", args: [backup], yes: true, limits: { answerMs: 700 } })
    expect(code).toBe(6)
    expect(said).toContain("does not stay on hold")
    expect(link(world)).toBe("data-1")
    expect(world.left()).toEqual([])
  })
})
