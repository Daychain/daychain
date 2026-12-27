#!/usr/bin/env bun
// Shows the whole way in a terminal, on a Linux computer with Docker: what the
// server can do, a first version, a new one that changes the data, one that fails,
// one that goes back by itself, going back by hand, and a second product beside it.
// You decide, as you would later.
//   bun live/bin/try.ts                                 asks you
//   bun live/bin/try.ts --yes                           answers "yes" by itself
//   bun live/bin/try.ts --folder <product> [--live <file>]   the same with a product of your own
// Everything listens on this computer only. All of it is removed at the end, also
// when the window closes, and a products keeper that already runs here is left alone.

import { spawn } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statfsSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { parseArgs } from "node:util"
import type { ValidationRun } from "../../engine/src/computer/contract"
import { docker } from "../../engine/src/computer/docker"
import { loadRecipe } from "../../engine/src/computer/recipe"
import { localDrivers } from "../../engine/src/computer/registry"
import type { Id, LivePlace, LiveRecipe, Release } from "../contract"
import { EDITS, productAt, SAID } from "../example/releases"
import { frontAt } from "../src/front/client"
import { cardLines, createLive, Stop, waitFor } from "../src/index"
import { innerHost } from "../src/keeper/carry"
import { doorAt } from "../src/keeper/door"
import { listening } from "../src/keeper/look"
import { runKeeper } from "../src/keeper/main"
import { firewall, type Guard, useRange } from "../src/keeper/net"
import { liveRecipeOf } from "../src/recipe"
import { serverTarget } from "../src/targets/server"
import { says, wordDigest } from "../src/words"

const { values: chosen } = parseArgs({
  options: {
    yes: { type: "boolean", default: false }, port: { type: "string", default: "18090" },
    /** A product of your own, with its .daychain/computer.yaml. And what it says about running live, as YAML. */ folder: { type: "string" }, live: { type: "string" },
    /** A folder on the disk that Daychain would use, and one in memory for what must not reach a disk. */ home: { type: "string", default: "/var/tmp" }, memory: { type: "string", default: "/dev/shm" },
  },
})
const FACTORY = "try", RANGE = "10.214", MINE = `dc-live-${FACTORY}.`, NAME = "daychain-try-", YOU = "person:you" as const, port = Number(chosen.port), LEAST_MB = 3 * 1024
const colour = process.stdout.isTTY && !process.env.NO_COLOR, bold = (text: string) => (colour ? `\x1b[1m${text}\x1b[0m` : text), faint = (text: string) => (colour ? `\x1b[2m${text}\x1b[0m` : text)
const title = (text: string) => console.log(`\n${bold(text)}`), line = (text: string) => console.log(`  ${text}`)
// The window can be gone before the work is.
for (const stream of [process.stdout, process.stderr]) stream.on("error", () => {})

const typed: string[] = []
let wake = () => {}, ended = false
const input = chosen.yes ? null : createInterface({ input: process.stdin })
input?.on("line", text => { typed.push(text); wake() })
input?.on("close", () => { ended = true; wake() })
async function answer(question: string): Promise<string> {
  process.stdout.write(`\n${bold(question)} `)
  while (!typed.length && !ended) await new Promise<void>(resolve => { wake = resolve })
  return (typed.shift() ?? "").trim()
}
/** Only a clear yes is one. No answer is a no. */
async function ask(question: string): Promise<boolean> {
  if (chosen.yes) { console.log(`\n${bold(question)} (yes or no) yes`); return true }
  return /^y(es)?$/i.test(await answer(`${question} (yes or no)`))
}

// ── What it needs ──
const uid = process.getuid?.() ?? -1, refuse = (why: string): never => { console.error(why); process.exit(1) }
if (process.platform !== "linux") refuse(`This needs a Linux computer with Docker, because the keeper of products runs there. Copy this whole project to your server, not only the folder live, and start it there with: bun live/bin/try.ts`)
if (uid !== 0 && uid !== 1000) refuse("Start this as the administrator (sudo), because it has to hand files to the user that a product runs as.")
if (!Number.isInteger(port) || port < 1024 || port > 65_535) refuse("The port has to be a number from 1024 to 65535.")
await docker(["version", "--format", "{{.Server.Version}}"]).catch(() => refuse("Docker does not answer."))
for (const folder of [chosen.home!, chosen.memory!]) if (!existsSync(folder)) refuse(`There is no folder ${folder}. Choose another one with --home or --memory.`)

// ── What an earlier try left behind ──
const lines = async (args: string[]) => (await docker(args)).split("\n").filter(Boolean), roots = [...new Set([chosen.home!, chosen.memory!, "/tmp"])]
const words = (pid: string) => { try { return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").join(" ") } catch { return "" } }
/** Everything that this program ever makes carries one of these names, and nothing else does. */
async function leftovers() {
  const named = async (args: string[]) => (await lines(args)).filter(name => name.startsWith(MINE))
  /** The sealed computers in which something was being built, by the lease that was written on them. */
  const leased = async (args: string[], name: string) => (await lines([...args, "--filter", "label=dev.daychain.lease", "--format", `{{.${name}}}\t{{.Label "dev.daychain.lease"}}`])).map(text => text.split("\t")).filter(([, lease]) => lease?.startsWith(`live-${FACTORY}-`)).map(([one]) => one!)
  return {
    containers: [...(await named(["ps", "-a", "--format", "{{.Names}}"])), ...(await leased(["ps", "-a"], "Names"))], volumes: [...(await named(["volume", "ls", "--format", "{{.Name}}"])), ...(await leased(["volume", "ls"], "Name"))], networks: await named(["network", "ls", "--format", "{{.Name}}"]),
    images: await lines(["images", "--format", "{{.Repository}}:{{.Tag}}", "--filter", `reference=dc-live/${FACTORY}.*`]), folders: roots.flatMap(root => (existsSync(root) ? readdirSync(root).filter(name => name.startsWith(NAME)).map(name => join(root, name)) : [])),
  }
}
async function sweep(): Promise<void> {
  const { containers, volumes, networks, images, folders } = await leftovers()
  // The front of a try that was cut off goes on alone. It is ended only when it is surely that one.
  for (const folder of folders) { const file = join(folder, "front.pid"), pid = existsSync(file) ? readFileSync(file, "utf8").trim() : ""; if (/^\d+$/.test(pid) && words(pid).includes(folder)) process.kill(Number(pid)) }
  for (const [kind, names] of [[["rm", "-f"], containers], [["volume", "rm"], volumes], [["network", "rm"], networks], [["image", "rm"], images]] as const) for (const name of names) await docker([...kind, name]).catch(() => {})
  for (const folder of folders) rmSync(folder, { recursive: true, force: true })
}
const old = await leftovers(), other = old.folders.map(folder => join(folder, "try.pid")).filter(file => existsSync(file)).map(file => readFileSync(file, "utf8").trim()).find(pid => /^\d+$/.test(pid) && words(pid).includes("try.ts"))
if (other) refuse(`This runs already, as program ${other}. Go on in that window, or end it there with Ctrl and C.`)
if (Object.values(old).some(list => list.length)) {
  console.log(`An earlier try was cut off and left something behind: ${[...old.containers, ...old.volumes, ...old.networks, ...old.images, ...old.folders].join(", ")}. All of it was made by this program.`)
  if (!(await ask("Remove it and go on?"))) refuse("Nothing was changed.")
  await sweep()
  await Bun.sleep(300)
}
if (listening().has(port)) refuse(`Another program uses port ${port} already. Choose another one with --port.`)
const freeMb = Math.floor((({ bavail, bsize }) => bavail * bsize)(statfsSync(chosen.home!)) / 1024 ** 2)
if (freeMb < LEAST_MB) refuse(`Only ${freeMb} MB are free in ${chosen.home}, and this needs ${LEAST_MB} MB. Make room, or choose a folder on another disk with --home.`)

useRange(RANGE)
const home = mkdtempSync(join(chosen.home!, NAME)), run = mkdtempSync(join(chosen.memory!, NAME)), admin = join(run, "front.sock"), going = new AbortController()
writeFileSync(join(home, "try.pid"), String(process.pid))
// The rule in the firewall needs the administrator. Without it this one shop could reach programs on this computer, and that is said.
const wall = firewall(), guard: Guard = uid === 0 ? wall : { up: async () => {}, stands: async () => false, down: async () => {} }
const front = spawn(process.execPath, [join(import.meta.dir, "front.ts"), "--port", String(port), "--admin", admin, "--file", join(home, "routes.json")], { stdio: ["ignore", "ignore", "ignore"], detached: true })
writeFileSync(join(home, "front.pid"), String(front.pid))

let keeper: Awaited<ReturnType<typeof runKeeper>> | null = null, ending = false, busy: Promise<unknown> = Promise.resolve()
const crowds: (() => void)[] = []
async function finish(code: number): Promise<never> {
  // Whoever comes second waits for the first one to be done.
  if (ending) return new Promise<never>(() => {})
  ending = true
  going.abort()
  for (const stop of crowds) stop()
  title("Clearing up")
  try {
    // What is being built has a computer of its own, which it takes away itself.
    await Promise.race([busy.catch(() => {}), Bun.sleep(30_000)])
    if (keeper) { await keeper.carrier.idle(); for (const row of keeper.book.places()) { keeper.carrier.take({ do: "remove", id: `last-${row.net}`, place: row.id, by: YOU }, new Map(), FACTORY); await keeper.carrier.idle() } await keeper.stop() }
  } catch (error) { line(says(error)) }
  await guard.down().catch(() => {})
  front.kill()
  await sweep().catch(error => line(says(error)))
  const left = Object.values(await leftovers().catch(() => ({}))).flat()
  line(left.length ? `Something is still there: ${left.join(", ")}` : "The products, their data, their copies and their networks are gone.")
  process.exit(code)
}
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]] as const) process.on(signal, () => void finish(code))

// ── The products ──
type Product = { project: string; name: string; said: Partial<LiveRecipe>; versions: Record<Id, string[]>; at(version: Id): string }
let made = 0
const folder = (): string => { const path = join(home, `source-${++made}`); mkdirSync(path); return path }
/** What each number is made from. In Daychain these are commits that the factory merged. */
const shop: Product = { project: "shop", name: "The shop", said: SAID.shop, versions: { "1": [], "2": ["search"], "3": ["search", "broken"], "4": ["search", "leak"] }, at: version => productAt("shop", folder(), shop.versions[version]!) }
const letters: Product = { project: "letters", name: "The letters", said: SAID.letters, versions: { "1": [] }, at: version => productAt("letters", folder(), letters.versions[version]!) }
/** Your folder as it was when the version was made, so that a version stays what it is. */
const kept = new Map<Id, string>()
const own: Product = { project: "own", name: "Your product", said: chosen.live ? (Bun.YAML.parse(readFileSync(chosen.live, "utf8")) as Partial<LiveRecipe>) : {}, versions: {}, at(version) { if (!kept.has(version)) { const path = folder(); cpSync(resolve(chosen.folder!), path, { recursive: true, filter: from => !/\/(node_modules|\.git)$/.test(from) }); kept.set(version, path) } return kept.get(version)! } }
const products = chosen.folder ? [own] : [shop, letters], byName = (project: string) => products.find(one => one.project === project)!

const at = (host: string, path: string, body?: object) => fetch(`http://127.0.0.1:${port}${path}`, { method: body ? "POST" : "GET", redirect: "manual", headers: { host, connection: "close", ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30_000) }).then(async answer => ({ status: answer.status, text: await answer.text() }))
/** Stands in for the user tester of Daychain, who uses the trial in a browser. This one only asks for a few things. */
async function tester(o: { project: string; revision: `sha256:${string}`; release: Id; url: string }): Promise<{ run: ValidationRun; titles: Map<string, string> }> {
  const { hostname } = new URL(o.url), order = (extra = {}) => at(hostname, "/orders", { product: 1, amount: 2, customer: "Made-up customer", ...extra }), began = Date.now(), verdicts: ValidationRun["verdicts"] = []
  const checks: [string, string, () => Promise<boolean>][] = o.project === "shop" ? [
    ["SHOP-1", "Seeing the products", async () => (await at(hostname, "/")).text.includes("Tomato seeds")], ["SHOP-2", "Ordering something", async () => (await order()).status === 201],
    ...(o.release === "1" ? [] : [["SHOP-3", "Searching for a product", async () => (await at(hostname, "/search?for=pot")).text.includes("Clay pot")], ["SHOP-4", "Leaving a note with an order", async () => (await order({ note: "Please ring twice" })).status === 201]] as [string, string, () => Promise<boolean>][]),
  ] : o.project === "letters" ? [["LETTER-1", "Writing a letter", async () => (await at(hostname, "/letters", { to: "A friend", body: "Hello" })).status === 201], ["LETTER-2", "Seeing how many were sent", async () => (await at(hostname, "/")).text.includes("letters are sent")]]
    : [["OWN-1", "Its front page answers", async () => (await at(hostname, "/")).status < 400]]
  for (const [assertion, , work] of checks) verdicts.push({ assertion, result: (await work().catch(() => false)) ? "pass" : "fail", observed: "", evidence: [] })
  return { run: { id: `try-${began}`, revision: o.revision, startedAt: began, endedAt: Date.now(), model: "none", cost: 0, verdicts, evidence: [], discovered: [] }, titles: new Map(checks.map(([id, name]) => [id, name])) }
}
/** Customers, ten times a second. Each request that gets no proper answer is counted. */
function customers(project: string) {
  const visits = { all: 0, lost: 0, longest: 0 }, host = innerHost(placeId(project)), open = new Set<Promise<void>>()
  let on = true
  const stop = () => { on = false }, done = (async () => {
    for (let n = 0; on; n++) {
      const began = performance.now(), body = n % 5 !== 4 ? undefined : project === "shop" ? { product: 1 + ((n >> 2) % 3), amount: 1, customer: `Customer ${n}` } : project === "letters" ? { to: `Customer ${n}`, body: "Hello" } : undefined
      visits.all++
      const one = at(host, project === "shop" && body ? "/orders" : project === "letters" && body ? "/letters" : "/", body).then(({ status }) => { if (status >= 400) visits.lost++ }, () => { visits.lost++ }).finally(() => { visits.longest = Math.max(visits.longest, performance.now() - began); open.delete(one) })
      open.add(one)
      await Bun.sleep(100)
    }
    await Promise.all([...open])
  })()
  crowds.push(stop)
  return { done: () => { stop(); return done }, reset: () => void Object.assign(visits, { all: 0, lost: 0, longest: 0 }), counted: () => { const text = `${visits.all} requests of customers meanwhile, ${visits.lost} lost, the longest wait ${(visits.longest / 1000).toFixed(1)} seconds.`; Object.assign(visits, { all: 0, lost: 0, longest: 0 }); return text } }
}

const placeId = (project: string) => `${FACTORY}.${project}.live`, places = new Map<string, LivePlace>(), openLine = doorAt(join(run, "doors", FACTORY, "door.sock"))
/** In Daychain secrets come from the vault. Here the program reads them from its own settings, for example PAY_KEY=... bun live/bin/try.ts. They are not shown. */
const secrets = (names: string[]) => { const none = names.filter(name => !process.env[name]); if (none.length) throw new Stop(`It needs ${none.join(" and ")}. Start this again with a value for it, for example a made-up one: ${none.map(name => `${name}=...`).join(" ")} bun live/bin/try.ts`); return { secrets: new Map(names.map(name => [name, process.env[name]!])) } }

try {
  for (const until = Date.now() + 10_000; !existsSync(admin); await Bun.sleep(50)) if (Date.now() > until) throw new Stop("The front does not start.")
  keeper = await runKeeper({ home: join(home, "keeper"), run, doors: join(run, "doors"), factories: [FACTORY], key: crypto.getRandomValues(new Uint8Array(32)), front: frontAt({ admin, address: "127.0.0.1", port }), guard, program: process.execPath, script: join(import.meta.dir, "../src/keeper/data/inside.ts"), every: 1_000 })
  const target = serverTarget({ kind: "server", at: "here" }, openLine)
  const live = createLive({
    factory: FACTORY, home: join(home, "factory"), places: () => [...places.values()], line: () => openLine, trialUrl: id => `http://${innerHost(id)}:${port}/`,
    vault: { versions: async () => new Map(), hand: async (_project, _place, names) => secrets(names) },
    workshop: {
      drivers: localDrivers(), approvedHosts: [], values: async () => [], test: o => tester(o),
      recipe: async project => ({ recipe: await loadRecipe(project === "own" ? resolve(chosen.folder!) : byName(project).at("1")), live: byName(project).said, digest: wordDigest(`the recipe of ${project}`) }),
      checkout: async (project, commit) => ({ folder: byName(project).at(commit), done: async () => {} }),
    },
  })
  const report = async (id: string) => waitFor(target, id, going.signal)

  async function release(product: Product, id: Id, name: string, changes: string[]): Promise<"live" | "not ready" | "no"> {
    const work = live.prepare({ id, name, project: product.project, commit: id, goals: [], place: places.get(product.project)!, signal: going.signal, onStep: text => line(faint(text)) })
    busy = work
    const version: Release = await work
    if (version.state !== "ready") { line(`This version is not offered to you. ${version.why}`); for (const one of version.log.filter(one => /^\S/.test(one.text)).slice(-3)) line(faint(one.text)); return "not ready" }
    // What is written down about the place comes from the keeper, for example that it was live before.
    const place = (await target.places()).find(one => one.id === placeId(product.project))!
    places.set(product.project, place)
    const { offer, seen } = await live.offer(version, place, await live.state(place.id), changes)
    console.log(`\n${cardLines(offer).map(text => `  | ${text}`).join("\n")}`)
    if (!(await ask(offer.card.title))) { line("Nothing was changed."); return "no" }
    const { id: order } = await live.goLive(offer, { offer: offer.id, seen, by: YOU, at: Date.now() }), result = await report(order)
    for (const step of result.steps) if (step.state !== "skipped") line(faint(`${step.step.padEnd(7)} ${String(step.ms ?? 0).padStart(5)} ms  ${step.says}`))
    line(result.says)
    return result.state === "done" ? "live" : "not ready"
  }
  async function back(project: string, id: string): Promise<void> {
    const state = await live.state(placeId(project))
    await live.goBack({ id, place: placeId(project), data: state.before?.data === "lost_since_copy", by: YOU, why: "I wanted to see it." })
    line((await report(id)).says)
  }
  async function byHand(project: string, crowd: ReturnType<typeof customers>): Promise<void> {
    const state = await live.state(placeId(project))
    if (!state.before) return
    title("Going back by hand")
    const place = placeId(project), cannot = state.before.data === "lost_since_copy"
    line(cannot ? `To version ${state.before.release}. What customers entered since the change is set aside for 30 days.` : `To version ${state.before.release}. Everything that customers entered is kept.`)
    if (!(await ask("Go back?"))) return
    crowd.reset()
    await back(project, `back-${project}-${Date.now()}`)
    await Bun.sleep(500)
    line(crowd.counted())
    const copy = cannot ? (await target.copies(place)).find(one => one.why === "before_restore") : null
    if (copy) { const { tables } = await live.setAside(place, copy.id); line(`Set aside: ${tables.map(table => `${table.all + table.perhaps} entries of "${table.table}"`).join(", ") || "nothing"}.`) }
  }
  async function open(product: Product): Promise<void> {
    const first = products[0] === product, { proposed } = await live.look({ kind: "server", at: "here" }, product.project), { live: recipe } = liveRecipeOf(await loadRecipe(product === own ? resolve(chosen.folder!) : product.at("1")), product.said)
    secrets(recipe.secrets)
    if (product === own && !recipe.data.length) line("Nothing says where it keeps data, so whatever it writes is gone with each new version. Say it in a file and give it with --live, for example: data: [{ kind: sqlite, name: main, path: /work/data/main.db }]")
    const kinds = recipe.data.length ? recipe.change || recipe.data.some(store => store.kind === "elsewhere") : false
    const mayBack = first && (await ask(`If a new version fails in its first 30 minutes, may Daychain put the one before back without asking you? ${kinds ? "It does so only when nothing that customers entered is lost." : ""}`.trim()))
    const place: LivePlace = { ...(proposed ?? { factory: FACTORY, project: product.project, name: "live", kind: "live", target: { kind: "server", at: "here" }, addresses: [], settings: {}, keep: { logDays: 14, copies: { daily: 7, weekly: 4 }, releases: 3 }, first: null }), id: placeId(product.project), limits: recipe.limits, alone: { back: mayBack ? { minutes: 30, by: YOU, at: Date.now() } : null, live: null } }
    places.set(product.project, place)
    await live.order({ do: "settings", id: `place-${product.project}`, place: place.id, to: place, by: YOU })
    await report(`place-${product.project}`)
  }
  const where = (project: string) => line(`You can open it on this computer: http://${innerHost(placeId(project))}:${port}/`)

  title("What this server can do")
  const { facts } = await live.look({ kind: "server", at: "here" }, products[0]!.project)
  for (const fact of facts.lines) line(`${fact.ok ? "yes" : "no "}  ${fact.what}: ${fact.found}${fact.fix ? ` ${fact.fix}` : ""}`)
  if (!facts.system?.docker) throw new Stop("This server cannot keep a product.")
  if (uid !== 0) line(faint("The wall needs the administrator (sudo). Without it, a product could reach other programs on this computer."))
  if (uid !== 0 && chosen.folder && !(await ask("Go on without the wall, with your own product?"))) await finish(0)

  await open(products[0]!)
  title("The first version")
  const first = products[0]!, opens = first === own ? { name: "The first version", words: ["It is there."] } : EDITS.first!
  if ((await release(first, "1", opens.name, opens.words)) !== "live") await finish(first === own ? 1 : 0)
  where(first.project)
  line(faint(`When this is a server, first run this on your own computer: ssh -L ${port}:127.0.0.1:${port} your-server`))
  const crowd = customers(first.project)
  await Bun.sleep(2_000)
  line((await live.state(placeId(first.project))).says)

  if (first === own) {
    for (let version = 2; !chosen.yes; version++) {
      const name = await answer(`Change something in ${resolve(chosen.folder!)}, and type a name for the new version. Or press Enter to go on.`)
      if (!name) break
      crowd.reset()
      await release(own, String(version), name, [name])
      await Bun.sleep(1_000)
      line(crowd.counted())
    }
    await byHand("own", crowd)
  } else {
    title("A new version that changes the data, while customers use the shop")
    crowd.reset()
    const second = await release(shop, "2", EDITS.search!.name, EDITS.search!.words)
    await Bun.sleep(1_000)
    line(crowd.counted())

    if (second === "live") {
      title("A version in which ordering does not work")
      await release(shop, "3", EDITS.broken!.name, EDITS.broken!.words)

      title("A version that looks right, and runs out of memory after a while")
      crowd.reset()
      if ((await release(shop, "4", EDITS.leak!.name, EDITS.leak!.words)) === "live") {
        line(faint("Customers use it. This takes up to a minute."))
        const place = placeId("shop"), said = new Set<string>()
        for (const until = Date.now() + 60_000; Date.now() < until; await Bun.sleep(500)) {
          const state = await live.state(place)
          for (const fault of state.faults) if (!said.has(fault.facts[0]!)) { said.add(fault.facts[0]!); line(fault.facts[0]!) }
          if (state.release !== "4") break
        }
        const state = await live.state(place)
        if (state.release === "4") {
          line("It is still live, because you did not allow going back without asking.")
          if (await ask("Go back to the version before?")) await back("shop", "back-4")
        } else line(`Version ${state.release} is live again, with all orders. Nobody had to do anything.`)
        line(crowd.counted())
      }
    }
    await byHand("shop", crowd)

    title("A second product on the same server, with a database and a second program")
    if (await ask("Put it beside the shop? The first time this fetches PostgreSQL, about 150 MB.")) {
      crowd.reset()
      await open(letters)
      if ((await release(letters, "1", "Letters can be written", ["Customers write a letter, and it is sent."])) === "live") {
        where("letters")
        const more = customers("letters")
        await Bun.sleep(3_000)
        line(`The letters: ${more.counted()}`)
        line(`The shop: ${crowd.counted()}`)
        await more.done()
      }
    }
  }

  title("What was written down")
  for (const event of keeper.book.events(0, FACTORY)) if ((event.type === "live" || event.type === "back") && event.place.endsWith(".live")) line(`${new Date(event.at).toLocaleTimeString("en-GB")}  ${byName(event.place.split(".")[1]!).name}: ${event.type === "live" ? `version ${event.release} went live, decided by ${event.by === YOU ? "you" : event.by}` : `back from ${event.from} to ${event.to}, decided by ${event.by === YOU ? "you" : "Daychain, as you allowed"}`}`)
  if (!chosen.yes) await answer("Look around for as long as you like. Press Enter, and all of it is cleared up.")
  await crowd.done()
  await finish(0)
} catch (error) {
  if (!ending) console.error(`\n${says(error)}`)
  await finish(1)
}
