// A stage on a real server with real containers: a front and a keeper as programs
// of their own, the keeper started again whenever it ends (that is what systemd
// does), releases packed from the two products, and visitors that come every 20 ms.
// Everything is called dc-live-dctest.*, listens on 127.0.0.1 only, and is taken
// away. It has networks and a wall of its own, so a keeper that looks after real
// products on the same server is left alone.

import { type ChildProcess, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { docker } from "../../../engine/src/computer/docker"
import { loadRecipe } from "../../../engine/src/computer/recipe"
import { packSource } from "../../../engine/src/computer/source"
import { imageName, type Id, type LivePlace, type Order, type OrderReport, type PlaceState, type Rehearsal, type Release, type Yes } from "../../contract"
import { EDITS, productAt, SAID } from "../../example/releases"
import { doorAt } from "../../src/keeper/door"
import { makeOffer } from "../../src/offer"
import { pack } from "../../src/pack"
import { liveRecipeOf } from "../../src/recipe"
import { serverTarget } from "../../src/targets/server"
import { Later } from "../../src/words"

export const FACTORY = "dctest", PORT = 18080, RANGE = "10.215", TABLE = `dc_live_${RANGE.replace(".", "_")}`
/** What Docker calls the things of these tests, and of nobody else. */
const MINE = `dc-live-${FACTORY}.`
export type Product = "shop" | "letters"
export const PERSON = "person:owner" as const

/** A number that nobody has. On a real server the keeper is also neither the user of a product nor root. */
export const KEEPER = 64_999, FRONT = 64_998
/** The rights that the unit of the keeper gets, and no others. The tests start as root only to be able to give exactly these.
 *  The folder of the tests lies in the home of somebody else, where this user may not pass. So it gets a view of its own, in which only that one folder is there. */
const VIEW = 'mount --rbind "$1" /mnt && mount -t tmpfs -o mode=755,size=64k tmpfs "$(dirname "$1")" && mkdir "$1" && mount --rbind /mnt "$1" && shift && exec "$@"'
const VIEWED = (folder: string) => ["unshare", "--mount", "--propagation", "slave", "sh", "-c", VIEW, "sh", folder, "setpriv"]
const asKeeper = (words: string[], folder: string) => [...VIEWED(folder), "--reuid", String(KEEPER), "--regid", String(KEEPER), "--groups", "docker", "--inh-caps", "+net_admin,+chown", "--ambient-caps", "+net_admin,+chown", ...words]
/** Without any right, and not in the group of Docker. */
const asFront = (words: string[], folder: string) => [...VIEWED(folder), "--reuid", String(FRONT), "--regid", String(FRONT), "--clear-groups", "--bounding-set", "-all", "--no-new-privs", ...words]

export type Stage = Awaited<ReturnType<typeof openStage>>
export async function openStage(base: string, o: { every?: number; slowly?: number } = {}) {
  const home = join(base, "home"), run = join(base, "run"), key = join(base, "key"), admin = join(run, "front/admin.sock"), routes = join(base, "front"), logs: string[] = []
  const target = serverTarget({ kind: "server", at: "here" }, doorAt(join(run, "doors", FACTORY, "door.sock")))
  let keeper: ChildProcess | null = null, front: ChildProcess | null = null, wanted = true, starts = 0, rehearsals = 0

  function program(name: string, file: string, args: string[], env: Record<string, string> = {}): ChildProcess {
    const words = (name === "front" ? asFront : asKeeper)([...(name === "keeper" && process.env.ONE_FILE ? [process.env.ONE_FILE] : [process.execPath, join(import.meta.dir, "../..", file)]), ...args], join(base, "..")), child = spawn(words[0]!, words.slice(1), { env: { PATH: process.env.PATH!, HOME: base, ...env }, stdio: ["ignore", "pipe", "pipe"] })
    for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (part: Buffer) => logs.push(`${name}: ${part.toString("utf8").trimEnd()}`))
    return child
  }
  const startFront = async () => {
    mkdirSync(join(run, "front"), { recursive: true })
    mkdirSync(routes, { recursive: true })
    await sh("chown", `${FRONT}:${KEEPER}`, join(run, "front"))
    await sh("chmod", "2750", join(run, "front"))
    await sh("chown", "-R", `${FRONT}:${FRONT}`, routes)
    front = program("front", "bin/front.ts", ["--port", String(PORT), "--admin", admin, "--file", join(routes, "routes.json")]) }
  const startKeeper = (dieAt?: string) => {
    starts++
    keeper = program("keeper", "test/on-server/keeper.ts", ["--home", home, "--run", run, "--front-admin", admin, "--front-port", String(PORT), "--factory", FACTORY, "--key", key, "--range", RANGE, "--every", String(o.every ?? 0), ...(o.slowly === undefined ? [] : ["--slowly", String(o.slowly)])], dieAt ? { DIE_AT: dieAt } : {})
    const mine = keeper
    mine.on("exit", () => { if (wanted && keeper === mine) setTimeout(() => { if (wanted && keeper === mine) startKeeper() }, 50) })
  }
  const answers = async () => { for (const until = Date.now() + 60_000; ; await Bun.sleep(30)) { try { return await target.places() } catch (error) { if (Date.now() > until) throw new Error(`The keeper does not come up. ${(error as Error).message}\n${logs.slice(-10).join("\n")}`) } } }
  const ended = (child: ChildProcess | null) => (!child || child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise<void>(resolve => child.once("exit", () => resolve())))

  const stage = {
    base, home, run, target, logs, get starts() { return starts }, get keeperPid() { return keeper?.pid ?? 0 },
    async open() {
      if ((await sh("ss", "-ltnH")).includes(`127.0.0.1:${PORT} `)) throw new Error(`Something listens on port ${PORT} already. Another run of these tests?`)
      // What a run left behind that was cut off.
      await stage.clean()
      for (const folder of [home, run]) mkdirSync(folder, { recursive: true })
      // Secrets lie in memory only, and the keeper checks that.
      await sh("mount", "-t", "tmpfs", "-o", "size=16m,mode=0755", "dctest", run)
      if (!existsSync(key)) writeFileSync(key, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 })
      await sh("chown", "-R", `${KEEPER}:${KEEPER}`, base)
      await stage.startAll()
    },
    /** Ends the keeper at once, as a crash would. It is started again right after. */
    kill() { keeper?.kill("SIGKILL") },
    /** The next one ends itself at this point. */
    async dieAt(point: string) { wanted = false; keeper?.kill("SIGKILL"); await ended(keeper); wanted = true; startKeeper(point); await answers() },
    async stopAll(how: NodeJS.Signals = "SIGTERM") { wanted = false; keeper?.kill(how); front?.kill(how); await Promise.all([ended(keeper), ended(front)]) },
    async startAll() { wanted = true; await startFront(); startKeeper(); await answers() },
    answers,

    place(product: Product, more: Partial<LivePlace> = {}): LivePlace {
      return { id: `${FACTORY}.${product}.live`, factory: FACTORY, project: product, name: "live", kind: "live", target: { kind: "server", at: "here" }, addresses: [{ host: `${product}.test`, kind: "server", records: [], state: "ok", why: "", certificate: null }], settings: {}, limits: SAID[product].limits!, alone: { back: null, live: null }, keep: { logDays: 14, copies: { daily: 0, weekly: 0 }, releases: 2 }, first: null, ...more }
    },
    async ask(order: Order, secrets: [string, string][] = []): Promise<OrderReport> {
      for (const until = Date.now() + 60_000; ;) { try { return await target.order(order, { secrets: new Map(secrets) }) } catch (error) { if (!(error instanceof Later) || Date.now() > until) throw error; await Bun.sleep(30) } }
    },
    async done(id: Id, ms = 240_000): Promise<OrderReport> {
      for (const until = Date.now() + ms; ; await Bun.sleep(40)) {
        const report = await target.report(id).catch(() => null)
        if (report && !["waiting", "running"].includes(report.state)) return report
        if (Date.now() > until) throw new Error(`The order ${id} does not end: ${JSON.stringify(report)}\n${logs.slice(-20).join("\n")}`)
      }
    },
    async carry(order: Order, secrets: [string, string][] = []) { await stage.ask(order, secrets); return stage.done(order.id) },
    /** Only for questions that change nothing. The keeper may just be on its way back. */
    async again<T>(work: () => Promise<T>): Promise<T> { for (const until = Date.now() + 30_000; ; await Bun.sleep(30)) { try { return await work() } catch (error) { if (Date.now() > until || !(error instanceof Later)) throw error } } },
    state: async (product: Product): Promise<PlaceState> => (await stage.again(() => target.state(`${FACTORY}.${product}.live`)))!,

    /** Packed as the factory does it, from the folder after these edits. What the user tester says is made up here; the whole way is in the try program. */
    async release(product: Product, id: Id, edits: string[], more: { data?: Release["data"]; rehearsal?: Rehearsal | null; secrets?: string[]; hosts?: string[]; settings?: Record<string, string>; over?: "beside" | "held" } = {}): Promise<Release> {
      const folder = productAt(product, mkdtempSync(join(base, "build-")), edits), recipe = await loadRecipe(folder)
      const { live, how } = liveRecipeOf(recipe, { ...SAID[product], ...(more.secrets ? { secrets: more.secrets } : {}), ...(more.hosts ? { hosts: more.hosts } : {}), ...(more.settings ? { settings: more.settings } : {}), ...(more.over ? { over: more.over } : {}) })
      const { leftOut, ...packed } = await pack({ files: packSource(folder), base: recipe.image, how, name: imageName(FACTORY, product, id), hide: [] })
      rmSync(folder, { recursive: true, force: true })
      return { id, project: product, name: EDITS[edits.at(-1) ?? "first"]!.name, commit: "0".repeat(39) + "1", goals: [], ...packed, from: { recipe: `sha256:${"0".repeat(64)}`, base: recipe.image, leftOut }, built: 0, live, data: more.data ?? { kind: "none", says: [], loses: [] }, proof: { tried: { run: "made-up", passed: 5, failed: 0, unproven: [] }, clean: true, rehearsal: more.rehearsal ?? null }, state: "ready", why: "", log: [] }
    },
    /** Rehearses, and gives the release with what came out. */
    async rehearsed(release: Release): Promise<Release> {
      const report = await stage.carry({ do: "rehearse", id: `rehearse-${release.id}-${++rehearsals}`, place: `${FACTORY}.${release.project}.live`, release })
      if (report.state !== "done" || !report.found || !("rehearsal" in report.found)) throw new Error(`The rehearsal did not end well: ${JSON.stringify(report)}`)
      return { ...release, data: report.found.data, proof: { ...release.proof, rehearsal: report.found.rehearsal } }
    },
    async liveOrder(release: Release, id = `live-${release.id}`): Promise<Extract<Order, { do: "live" }>> {
      const placeId = `${FACTORY}.${release.project}.live`, place = (await stage.again(() => target.places())).find(one => one.id === placeId)!, state = await stage.again(() => target.state(placeId))
      const { offer, seen } = makeOffer({ at: Date.now(), release, place, state, versions: new Map(), changes: EDITS.first!.words }), yes: Yes = { offer: offer.id, seen, by: PERSON, at: Date.now() }
      return { do: "live", id, place: placeId, offer, yes, release }
    },
    async goLive(release: Release, id?: string, secrets: [string, string][] = []) { return stage.carry(await stage.liveOrder(release, id), secrets) },
    async goBack(product: Product, id: string, data = false): Promise<OrderReport> {
      const state = await stage.state(product)
      return stage.carry({ do: "back", id, place: state.place, from: state.release!, to: state.before!.release, data: data ? { copy: state.before!.copy! } : null, by: PERSON, why: "a test" })
    },
    /** Every container of these tests that is there now, as Docker says it. */
    containers: async () => (await docker(["ps", "-a", "--filter", `name=^${MINE.replaceAll(".", "\\.")}`, "--format", "{{.Names}} {{.State}}"])).split("\n").filter(Boolean).sort(),
    async clean() {
      await stage.stopAll("SIGKILL")
      const all = async (args: string[]) => (await docker(args)).split("\n").filter(name => name.startsWith(MINE))
      for (const name of await all(["ps", "-a", "--format", "{{.Names}}"])) await docker(["rm", "-f", name]).catch(() => {})
      for (const name of await all(["volume", "ls", "--format", "{{.Name}}"])) await docker(["volume", "rm", name]).catch(() => {})
      for (const name of await all(["network", "ls", "--format", "{{.Name}}"])) await docker(["network", "rm", name]).catch(() => {})
      for (const name of (await docker(["images", "--format", "{{.Repository}}:{{.Tag}}", "--filter", `reference=dc-live/${FACTORY}.*`])).split("\n").filter(Boolean)) await docker(["image", "rm", name]).catch(() => {})
      while (await sh("mountpoint", "-q", run).then(() => true, () => false)) await sh("umount", run)
      for (const folder of ["home", "front", "run", "key"]) rmSync(join(base, folder), { recursive: true, force: true })
      await sh("nft", "delete", "table", "inet", TABLE).catch(() => {})
    },
  }
  // Whoever ends the tests in the middle finds nothing left of them.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => void stage.clean().finally(() => process.exit(130)))
  return stage
}

export function sh(...words: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(words[0]!, words.slice(1), { stdio: ["ignore", "pipe", "pipe"] })
    let out = "", err = ""
    child.stdout.on("data", part => (out += part))
    child.stderr.on("data", part => (err += part))
    child.on("error", reject)
    child.on("close", code => (code === 0 ? resolve(out.trim()) : reject(new Error(`${words[0]} ${code}: ${err.trim()}`))))
  })
}

// ── Visitors ──
export type Visit = { at: number; ms: number; status: number; kind: "look" | "order"; number: number | null; why: string }
/** One request every 20 ms, looks and orders in turn. Each has a mark of its own, so that every single one can be found again. */
export function visitors(product: Product, o: { every?: number; mark?: string; orders?: boolean } = {}) {
  const visits: Visit[] = [], open = new Set<Promise<void>>(), url = `http://127.0.0.1:${PORT}`, host = `${product}.test`, mark = o.mark ?? Math.random().toString(36).slice(2, 8), every = o.every ?? 20, began = performance.now()
  let n = 0, going = true
  const one = async (i: number) => {
    const order = o.orders !== false && i % 2 === 1, at = performance.now(), visit: Visit = { at: Math.round(at - began), ms: 0, status: 0, kind: order ? "order" : "look", number: null, why: "" }
    visits.push(visit)
    try {
      const body = product === "shop" ? { product: 1, amount: 1, customer: `${mark}-${i}` } : { to: `${mark}-${i}`, body: "Hello" }
      const answer = await fetch(url + (order ? (product === "shop" ? "/orders" : "/letters") : "/"), { method: order ? "POST" : "GET", headers: { host, connection: "close", ...(order ? { "content-type": "application/json" } : {}) }, ...(order ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30_000) })
      const text = await answer.text()
      visit.status = answer.status
      if (order && answer.status === 201) visit.number = i
      if (answer.status >= 400) visit.why = text.replace(/<[^>]+>/g, " ").trim().slice(-60)
    } catch (error) { visit.why = (error as Error).message.slice(0, 80) }
    visit.ms = Math.round(performance.now() - at)
  }
  const done = (async () => {
    while (going) {
      const mine = one(n++)
      open.add(mine)
      void mine.finally(() => open.delete(mine))
      // Holds the pace also when one round was late.
      await Bun.sleep(Math.max(0, began + n * every - performance.now()))
    }
    await Promise.all([...open])
  })()
  return {
    mark, visits,
    async stop() {
      going = false
      await done
      const lost = visits.filter(visit => visit.status === 0 || visit.status >= 400), taken = visits.filter(visit => visit.number !== null).map(visit => `${mark}-${visit.number}`), all = visits.map(visit => visit.ms).sort((a, b) => a - b)
      return { all: visits.length, lost, taken, longest: all.at(-1) ?? 0, usual: all[Math.floor(all.length / 2)] ?? 0 }
    },
  }
}
/** The orders that are in the database, read from it directly. */
export async function kept(product: Product, containers: string[]): Promise<Set<string>> {
  const web = containers.find(line => line.includes(`${product}.live`) && line.includes("-web ") && line.endsWith("running"))!.split(" ")[0]!
  const text = product === "shop"
    ? await docker(["exec", web, "node", "-e", 'const {DatabaseSync}=require("node:sqlite");for(const r of new DatabaseSync("data/shop.db").prepare("SELECT customer FROM orders").all())console.log(r.customer)'])
    : await docker(["exec", "--user", "999:999", `dc-live-${FACTORY}.letters.live-data-letters`, "psql", "-U", "app", "-d", "app", "-At", "-c", "SELECT to_name FROM letters"])
  return new Set(text.split("\n").filter(Boolean))
}
export const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "")
