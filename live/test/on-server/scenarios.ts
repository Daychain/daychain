// What else goes wrong with a product, with visitors coming in all the while.
//   scenarios.ts <base> [wrong|broken|leak|slow|open|both|much|odd|wide|loses|aside|settings|restart|disk|wall|trial|far ...]

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { docker } from "../../../engine/src/computer/docker"
import { containerName, type LivePlace, type Rehearsal, volumeName } from "../../contract"
import { lineOver, savedImage, serverTarget } from "../../src/targets/server"
import { wordDigest } from "../../src/words"
import { cardLines } from "../../src/offer"
import { FACTORY, kept, openStage, PERSON, PORT, type Product, RANGE, sh, TABLE, visitors } from "./stage"

const [base, ...chosen] = process.argv.slice(2), wants = (name: string) => !chosen.length || chosen.includes(name)
const stage = await openStage(base!, { every: 1_000, slowly: 1_000 })
let bad = 0, checks = 0, n = 0
const check = (what: string, right: boolean, more: unknown = "") => { checks++; if (!right) bad++; console.log(`${right ? "ok   " : "WRONG"} ${what}${more === "" ? "" : `  ${typeof more === "string" ? more : JSON.stringify(more)}`}`) }
const placeId = (product: Product) => `${FACTORY}.${product}.live`
const setUp = (product: Product, more: Partial<LivePlace> = {}) => stage.carry({ do: "settings", id: `place-${++n}`, place: placeId(product), to: stage.place(product, more), by: PERSON })
const remove = (product: Product) => stage.carry({ do: "remove", id: `remove-${++n}`, place: placeId(product), by: PERSON })
const until = async (what: string, ms: number, ask: () => Promise<boolean>) => { const began = Date.now(); while (Date.now() - began < ms) { if (await ask().catch(() => false)) return Date.now() - began; await Bun.sleep(100) } check(what, false, `not within ${ms} ms`); return -1 }
/** Counts the lost ones and looks each accepted order up in the database. */
async function sum(product: Product, load: ReturnType<typeof visitors>) {
  const { all, lost, taken, longest } = await load.stop(), there = await kept(product, await stage.containers()), missing = taken.filter(name => !there.has(name)).length
  const first = lost[0]?.at ?? 0, last = lost.at(-1)?.at ?? 0
  return { asked: all, lost: lost.length, longest, accepted: taken.length, missing, ...(lost.length ? { lostFor: `${last - first} ms`, how: Object.entries(Object.groupBy(lost, visit => String(visit.status))).map(([status, some]) => `${some!.length} x ${status}`).join(", ") } : {}) }
}
/** As if a rehearsal had found nothing. */
const FINE: Rehearsal = { at: 0, copy: "x", change: { ok: true, ms: 1, again: true }, newStarts: { ok: true, ms: 1, why: "" }, oldStarts: { ok: true, ms: 1, why: "" }, rows: [], waitMs: 1, backMs: 1 }
/** Asks for one page, as a visitor of this product. */
const page = async (product: Product, path = "/", ms = 30_000) => { const began = performance.now(), answer = await fetch(`http://127.0.0.1:${PORT}${path}`, { headers: { host: `${product}.test`, connection: "close" }, signal: AbortSignal.timeout(ms) }); return { status: answer.status, text: await answer.text(), ms: Math.round(performance.now() - began) } }
/** What visitors lost, apart from those who read the page of the front. */
const withoutPage = (lost: { status: number; why: string }[]) => lost.filter(visit => visit.status !== 503 || !/back in a moment/i.test(visit.why)).length
const back = { alone: { back: { minutes: 30, by: PERSON, at: Date.now() }, live: null } }

try {
  await stage.open()

  if (wants("wrong")) {
    console.log("\nA release that starts, says that it is ready, and shows a wrong page")
    await setUp("shop")
    await stage.goLive(await stage.release("shop", "1", []), `live-${++n}`)
    const load = visitors("shop")
    await Bun.sleep(500)
    const seen = await stage.rehearsed(await stage.release("shop", "2", ["wrong"])), stopped = await stage.goLive(seen, `live-${++n}`)
    check("the rehearsal sees it already", !seen.proof.rehearsal!.newStarts.ok && stopped.state === "undone" && /Basket/.test(stopped.says), stopped.says)
    // And when the rehearsal had not seen it.
    const report = await stage.goLive({ ...seen, proof: { ...seen.proof, rehearsal: FINE } }, `live-${++n}`)
    await Bun.sleep(500)
    const state = await stage.state("shop"), { missing, lost, ...rest } = await sum("shop", load)
    check("it is not put live, and the reason is there", report.state === "undone" && /Basket/.test(report.says), report.says)
    check("the version before is live, nobody noticed", state.release === "1" && lost === 0 && missing === 0, { lost, missing, ...rest })
    await remove("shop")
  }

  if (wants("broken")) {
    console.log("\nA release that looks right, and fails with every order")
    await setUp("shop", back)
    await stage.goLive(await stage.release("shop", "1", []), `live-${++n}`)
    const load = visitors("shop")
    await Bun.sleep(500)
    const began = Date.now(), report = await stage.goLive(await stage.rehearsed(await stage.release("shop", "2", ["broken"])), `live-${++n}`)
    check("it goes live, because nothing showed it before", report.state === "done", report.says)
    const live = Date.now()
    const ms = await until("it goes back by itself", 60_000, async () => (await stage.state("shop")).release === "1")
    await stage.target.report(`alone-x`).catch(() => null)
    await Bun.sleep(3_000)
    const state = await stage.state("shop"), result = await sum("shop", load)
    check("it goes back by itself", state.release === "1", `${ms} ms after it went live (${live - began} ms for the whole order)`)
    check("every order that was accepted is there", result.missing === 0, result)
    const events = [] as string[], stop = new AbortController()
    setTimeout(() => stop.abort(), 500)
    try { for await (const event of stage.target.events(0, stop.signal)) if (event.type === "back" || event.type === "fault") events.push(event.type === "back" ? `back by ${event.by}` : `${event.fault.kind} ${event.fault.did}`) } catch {}
    check("the reason and who did it are written down", events.includes("back by alone") && events.some(line => line.startsWith("errors")), [...new Set(events)].join(", "))
    const again = await stage.goLive(await stage.release("shop", "2", ["broken"], { data: { kind: "none", says: [], loses: [] }, rehearsal: FINE }), `live-${++n}`)
    check("a person can put the same one live again", again.state === "done")
    const second = visitors("shop")
    await Bun.sleep(8_000)
    const { lost } = await second.stop(), later = await stage.state("shop")
    check("it goes back again, and then stays there", later.release === "1" && !later.faults.length, { says: later.says, lost: lost.length })
    await remove("shop")
  }

  if (wants("leak")) {
    console.log("\nA release that keeps 1 MB of every visitor, with 128 MB of memory")
    await setUp("shop", back)
    await stage.goLive(await stage.release("shop", "1", []), `live-${++n}`)
    const load = visitors("shop")
    await Bun.sleep(500)
    const report = await stage.goLive(await stage.rehearsed(await stage.release("shop", "2", ["leak"])), `live-${++n}`)
    check("it goes live, because a short look does not show it", report.state === "done", report.says)
    const saw = new Set<string>()
    const ms = await until("it goes back by itself", 90_000, async () => { const state = await stage.state("shop"); for (const fault of state.faults) saw.add(`${fault.kind}: ${fault.facts.join(" ")}`); return state.release === "1" })
    await Bun.sleep(2_000)
    const result = await sum("shop", load), after = visitors("shop")
    await Bun.sleep(3_000)
    const calm = await sum("shop", after)
    check("it goes back by itself", (await stage.state("shop")).release === "1", `after ${ms} ms, seen: ${[...saw].join(" | ")}`)
    check("every order that was accepted is there", result.missing === 0, result)
    check("afterwards nothing is lost", calm.lost === 0 && calm.missing === 0, calm)
    await remove("shop")
  }

  if (wants("slow")) {
    console.log("\nA version that needs 14 seconds to start")
    await setUp("shop")
    await stage.goLive(await stage.release("shop", "1", []), `live-${++n}`)
    const slow = await stage.rehearsed(await stage.release("shop", "2", ["slow"])), order = await stage.liveOrder(slow, `live-${++n}`), told = cardLines(order.offer).find(line => line.includes("Back in a moment")) ?? ""
    check("the card says so before", /Visitors read "Back in a moment" for about \d+ seconds/.test(told), told.trim())
    let load = visitors("shop")
    await Bun.sleep(500)
    let report = await stage.carry(order), visits = await load.stop(), there = await kept("shop", await stage.containers())
    check("it goes live, and everybody reads the page meanwhile", report.state === "done" && withoutPage(visits.lost) === 0 && visits.longest < 3_000 && visits.taken.every(name => there.has(name)), { asked: visits.all, read: visits.lost.length, other: withoutPage(visits.lost), longest: visits.longest })
    load = visitors("shop")
    await Bun.sleep(500)
    report = await stage.goBack("shop", `back-${++n}`)
    visits = await load.stop()
    check("going back is quick", report.state === "done" && visits.lost.length === 0, { asked: visits.all, lost: visits.lost.length, longest: visits.longest })
    // As if the rehearsal had been much faster than the real thing.
    load = visitors("shop")
    await Bun.sleep(500)
    report = await stage.goLive({ ...slow, proof: { ...slow.proof, rehearsal: FINE } }, `live-${++n}`)
    visits = await load.stop()
    there = await kept("shop", await stage.containers())
    check("when nobody knew it, they wait ten seconds, read the page, and then get it", report.state === "done" && withoutPage(visits.lost) === 0 && visits.lost.length > 0 && visits.longest > 9_000 && visits.longest < 13_000 && visits.taken.every(name => there.has(name)), { asked: visits.all, read: visits.lost.length, other: withoutPage(visits.lost), longest: visits.longest })
    await Bun.sleep(3_000)
    const state = await stage.state("shop")
    check("those who read the page are not counted as failed", !state.faults.length && state.does === "well" && state.now!.asked > 0 && state.now!.failed === 0, state.says)
    await remove("shop")
  }

  if (wants("open")) {
    console.log("\nSomebody waits for a page that takes six seconds, while it changes over")
    await setUp("shop")
    await stage.goLive(await stage.release("shop", "1", ["report"]), `live-${++n}`)
    const two = await stage.rehearsed(await stage.release("shop", "2", ["report", "search"])), order = await stage.liveOrder(two, `live-${++n}`), load = visitors("shop")
    await Bun.sleep(300)
    const asked = page("shop", "/report")
    await Bun.sleep(300)
    const report = await stage.carry(order), answer = await asked, { lost, missing, ...rest } = await sum("shop", load)
    check("he gets it whole, and nobody loses anything", report.state === "done" && answer.status === 200 && answer.text.includes("The report is ready.") && lost === 0 && missing === 0, { "after ms": answer.ms, lost, missing, ...rest })
    await remove("shop")
  }

  if (wants("both")) {
    console.log("\nTwo products of one server change at the same time")
    await setUp("shop")
    await setUp("letters")
    await stage.goLive(await stage.release("shop", "1", []), `live-${++n}`)
    await stage.goLive(await stage.release("letters", "1", []), `live-${++n}`)
    const two = await stage.rehearsed(await stage.release("shop", "2", ["search"])), other = await stage.rehearsed(await stage.release("letters", "2", ["stamps"])), loads = [visitors("shop"), visitors("letters")]
    await Bun.sleep(500)
    const orders = [await stage.liveOrder(two, `live-${++n}`), await stage.liveOrder(other, `live-${++n}`)], reports = await Promise.all(orders.map(order => stage.carry(order)))
    await Bun.sleep(500)
    const sums = [await sum("shop", loads[0]!), await sum("letters", loads[1]!)]
    check("both arrive, and no visitor of either loses anything", reports.every(report => report.state === "done") && sums.every(one => one.lost === 0 && one.missing === 0), sums)
    await remove("shop")
    await remove("letters")
  }

  if (wants("much")) {
    console.log("\nA product with much data")
    await setUp("shop", { limits: { memoryMb: 128, cpus: 1, pids: 64, diskMb: 2048 } })
    await stage.goLive(await stage.release("shop", "1", []), `live-${++n}`)
    const web = containerName(placeId("shop"), "1", "web")
    await docker(["exec", web, "node", "-e", 'const{DatabaseSync}=require("node:sqlite");const d=new DatabaseSync("data/shop.db");d.exec("PRAGMA busy_timeout=9000");for(let i=0;i<30;i++)d.exec("INSERT INTO orders (product, amount, customer) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000) SELECT 1, i, hex(randomblob(250)) FROM n")'])
    const bytes = Number(await docker(["exec", web, "stat", "-c", "%s", "data/shop.db"])), seen = await stage.rehearsed(await stage.release("shop", "2", ["search"])), order = await stage.liveOrder(seen, `live-${++n}`), load = visitors("shop")
    await Bun.sleep(500)
    const report = await stage.carry(order)
    const visits = await load.stop(), web2 = (await stage.containers()).find(line => line.includes("shop.live-2") && line.endsWith("running"))!.split(" ")[0]!
    const found = new Set((await docker(["exec", web2, "node", "-e", 'const {DatabaseSync}=require("node:sqlite");for(const r of new DatabaseSync("data/shop.db").prepare("SELECT customer FROM orders WHERE length(customer) < 100").all())console.log(r.customer)'])).split("\n")), rows = await docker(["exec", web2, "node", "-e", 'const {DatabaseSync}=require("node:sqlite");console.log(new DatabaseSync("data/shop.db").prepare("SELECT count(*) AS n FROM orders WHERE length(customer) > 100").get().n)'])
    check("it goes live, all of it is there, and what the rehearsal measured was about right", report.state === "done" && rows === "600000" && visits.taken.every(name => found.has(name)) && withoutPage(visits.lost) === 0, { "data in MB": Math.round(bytes / 1e6), "the card said seconds": order.offer.wait, steps: report.steps.map(step => `${step.step} ${step.ms}`).join(", "), asked: visits.all, "read the page": visits.lost.length, longest: visits.longest })
    await remove("shop")
  }

  if (wants("odd")) {
    console.log("\nA product that sends what no server should send")
    await setUp("shop")
    await setUp("letters")
    await stage.goLive(await stage.release("shop", "1", ["odd"]), `live-${++n}`)
    await stage.goLive(await stage.release("letters", "1", []), `live-${++n}`)
    const load = visitors("letters"), got: string[] = []
    for (let i = 0; i < 25; i++) for (const path of ["/odd/low", "/odd/high", "/odd/text", "/odd/half"]) got.push(await page("shop", path, 5_000).then(answer => String(answer.status), () => "cut off"))
    const { lost, missing } = await sum("letters", load), after = await page("shop")
    check("only that one request goes wrong, and the front goes on for everybody", after.status === 200 && lost === 0 && missing === 0, { ...Object.fromEntries(Object.entries(Object.groupBy(got, one => one)).map(([what, all]) => [what, all!.length])), lost, missing })
    await remove("shop")
    await remove("letters")
  }

  if (wants("wide")) {
    console.log("\nA change that adds a table with 701 fields")
    await setUp("shop")
    await stage.goLive(await stage.release("shop", "1", []), `live-${++n}`)
    const seen = await stage.rehearsed(await stage.release("shop", "2", ["wide"])), report = await stage.goLive(seen, `live-${++n}`)
    check("it is read whole, and goes live", seen.data.kind === "adds" && seen.proof.rehearsal!.change.ok && report.state === "done", [seen.data.says.join(" ").slice(0, 160), report.says])
    const back = await stage.goBack("shop", `back-${++n}`)
    check("and back", back.state === "done", back.says)
    await remove("shop")
  }

  if (wants("loses")) {
    console.log("\nA change that throws entries away")
    await setUp("shop", back)
    await stage.goLive(await stage.release("shop", "1", []), `live-${++n}`)
    const load = visitors("shop")
    await Bun.sleep(500)
    await load.stop()
    const seen = await stage.rehearsed(await stage.release("shop", "2", ["fewer"])), order = await stage.liveOrder(seen, `live-${++n}`), lines = cardLines(order.offer)
    check("the card says how many, first of all that could go wrong, and promises nothing", order.offer.data === "breaks" && /"orders" has \d+ entries now and \d+ after this\. 3 are gone\./.test(lines[lines.indexOf("What could go wrong") + 1] ?? "") && !lines.join().includes("nothing was lost") && lines.join().includes("does not go back by itself"), lines.slice(lines.indexOf("What could go wrong"), lines.indexOf("Goes to")).filter(Boolean).map(line => line.trim()).join(" / "))
    await remove("shop")
  }

  if (wants("aside")) for (const [product, edit] of [["shop", "rename"], ["letters", "words"]] as const) {
    console.log(`\nGoing back over a change of the data, and what was entered since (${product})`)
    await setUp(product, { limits: { memoryMb: 192, cpus: 1, pids: 64, diskMb: 512 } })
    await stage.goLive(await stage.release(product, "1", []), `live-${++n}`)
    const early = visitors(product)
    await Bun.sleep(600)
    const before = (await early.stop()).taken, seen = await stage.rehearsed(await stage.release(product, "2", [edit]))
    check("the change breaks the version before", seen.data.kind === "breaks" && !seen.data.loses.length, seen.data.says.join(" "))
    await stage.goLive(seen, `live-${++n}`)
    const since = visitors(product)
    await Bun.sleep(600)
    const later = (await since.stop()).taken, report = await stage.goBack(product, `back-${++n}`, true), there = await kept(product, await stage.containers())
    check("the version before is there, with everything from before the change", report.state === "done" && before.every(name => there.has(name)) && later.every(name => !there.has(name)), report.says)
    const copy = (await stage.target.copies(placeId(product))).find(one => one.why === "before_restore")!, began = Date.now(), aside = await stage.target.aside(placeId(product), copy.id), ms = Date.now() - began, [table] = aside.tables, names = new Set(table?.rows.map(row => row[table.columns.indexOf(product === "shop" ? "customer" : "to_name")]))
    check("exactly what was entered since can be read", aside.tables.length === 1 && later.length > 0 && table!.all === later.length && table!.perhaps === 0 && later.every(name => names.has(name)), { entered: later.length, found: table?.all, perhaps: table?.perhaps, fields: table?.columns, ms })
    const left = (await stage.containers()).filter(line => /aside|helper/.test(line))
    check("reading it leaves nothing behind", !left.length && !readdirSync(stage.run).some(name => name.startsWith("aside-")) && (await page(product)).status === 200, left.join())
    // One letter in one file, as a disk that is going bad would do it.
    const checkCopy = () => stage.carry({ do: "check", id: `check-${++n}`, place: placeId(product), copy: copy.id }), good = await checkCopy()
    const folder = join(stage.home, "copies", placeId(product), copy.id), file = join(folder, [...new Bun.Glob("**/*.{db,dump}").scanSync({ cwd: folder })][0]!), bytes = readFileSync(file)
    bytes[bytes.length >> 1]! ^= 1
    writeFileSync(file, bytes)
    const bad = await checkCopy(), listed = (await stage.target.copies(placeId(product))).find(one => one.id === copy.id)!, again = await stage.carry({ do: "restore", id: `restore-${++n}`, place: placeId(product), copy: copy.id, by: PERSON })
    check("a copy can be checked, and one wrong letter in it is found", good.state === "done" && bad.state === "undone" && listed.checked?.ok === false, [good.says, bad.says])
    check("a damaged copy does not go back, and the product goes on", again.state === "undone" && /That copy is damaged/.test(again.says) && (await page(product)).status === 200, again.says)
    await remove(product)
  }

  if (wants("settings")) {
    console.log("\nNew settings and a new secret while customers use it")
    const [first, second] = [`value-${crypto.randomUUID()}`, `value-${crypto.randomUUID()}`]
    await setUp("shop")
    await stage.goLive(await stage.release("shop", "1", ["mode"], { secrets: ["PAY_KEY"], settings: { OPENING: "from nine to five" } }), `live-${++n}`, [["PAY_KEY", first]])
    const web = async () => (await stage.containers()).find(line => line.includes("shop.live-1") && line.endsWith("running"))!.split(" ")[0]!, started = async () => docker(["inspect", "--format", "{{.State.StartedAt}} {{.Id}}", await web()]), has = async (value: string) => (await docker(["exec", await web(), "sh", "-c", "cat /proc/[0-9]*/environ 2>/dev/null; true"])).includes(value), load = visitors("shop")
    const set = async (settings: Record<string, string>, secret: string) => stage.carry({ do: "settings", id: `place-${++n}`, place: placeId("shop"), to: stage.place("shop", { settings }), by: PERSON }, [["PAY_KEY", secret]])
    const then = await started(), same = await set({}, first), after = await started()
    check("nothing starts anew when nothing is different", same.state === "done" && then === after)
    const mode = await set({ OPENING: "at night" }, first)
    check("a new setting arrives", mode.state === "done" && (await page("shop")).text.includes("at night"), mode.says)
    const secret = await set({ OPENING: "at night" }, second)
    check("a new secret arrives, and the old one is gone", secret.state === "done" && (await has(second)) && !(await has(first)), secret.says)
    const wrong = await set({ OPENING: "at night", NODE_OPTIONS: "--no-such-option" }, second), result = await sum("shop", load)
    check("settings with which it does not start are taken back, with the reason", wrong.state === "undone" && (await page("shop")).text.includes("at night") && !("NODE_OPTIONS" in (await stage.again(() => stage.target.places())).find(one => one.id === placeId("shop"))!.settings), wrong.says)
    check("nobody lost anything through all of it", result.lost === 0 && result.missing === 0, result)
    await remove("shop")
  }

  if (wants("restart")) {
    console.log("\nThe server starts again (played: all containers killed, both programs killed, the memory folder empty, the wall gone)")
    const secret = `value-${crypto.randomUUID()}`
    await setUp("shop")
    await setUp("letters")
    const one = await stage.release("shop", "1", [], { secrets: ["PAY_KEY"] }), l1 = await stage.release("letters", "1", [])
    check("shop with a secret is live", (await stage.goLive(one, `live-${++n}`, [["PAY_KEY", secret]])).state === "done")
    check("letters is live", (await stage.goLive(l1, `live-${++n}`)).state === "done")
    const v2 = await stage.rehearsed(await stage.release("shop", "2", ["search"], { secrets: ["PAY_KEY"] })), l2 = await stage.rehearsed(await stage.release("letters", "2", ["stamps"]))
    const power = async () => {
      await stage.stopAll("SIGKILL")
      const running = (await stage.containers()).filter(line => line.endsWith("running")).map(line => line.split(" ")[0]!)
      if (running.length) await docker(["kill", ...running]).catch(() => {})
      for (const name of readdirSync(stage.run)) rmSync(join(stage.run, name), { recursive: true, force: true })
      await sh("nft", "delete", "table", "inet", TABLE).catch(() => {})
    }
    for (const point of [null, "copy:made", "change:running", "start:done", "switch:written", "rest:begun"]) {
      const shop = visitors("shop", { mark: `r${++n}` }), letters = visitors("letters", { mark: `r${++n}` })
      await Bun.sleep(600)
      const early = [await shop.stop(), await letters.stop()]
      let id = ""
      if (point) { id = `live-${++n}`; const order = await stage.liveOrder(v2, id); await stage.dieAt(point); await stage.ask(order, [["PAY_KEY", secret]]); await until("it was killed there", 20_000, async () => !(await stage.target.places().then(() => true, () => false))) }
      await power()
      const began = Date.now()
      await stage.startAll()
      await until("both answer again", 60_000, async () => { for (const product of ["shop", "letters"]) { const answer = await fetch(`http://127.0.0.1:${PORT}/`, { headers: { host: `${product}.test`, connection: "close" }, signal: AbortSignal.timeout(2_000) }); if (answer.status !== 200) return false } return true })
      const ms = Date.now() - began, report = id ? await stage.done(id) : null, containers = await stage.containers(), state = await stage.state("shop"), has = [await kept("shop", containers), await kept("letters", containers)], missing = early.map((one, i) => one.taken.filter(name => !has[i]!.has(name)).length)
      const web = containers.filter(line => line.includes("shop.live-") && line.endsWith("running"))
      check(`restart ${point ? `during a change, at ${point}` : "in quiet times"}`, missing.every(one => one === 0) && web.length === 1 && state.release === (point ? "2" : "1") && (!report || report.state === "done"), `both answer ${ms} ms after the programs were started (${Date.now() - began} ms until all is done), ${early.map(one => one.taken.length).join(" and ")} orders from before, ${missing.join(" and ")} missing${report ? `, order ${report.state}` : ""}`)
      if (point) await stage.goBack("shop", `back-${++n}`)
    }
    check("letters goes on too", (await stage.goLive(l2, `live-${++n}`)).state === "done")

    console.log("\nWhere the secret can be read")
    const web = (await stage.containers()).find(line => line.includes("shop.live-"))!.split(" ")[0]!, has = (text: string) => text.includes(secret)
    check("the product has it", has(await docker(["exec", web, "sh", "-c", "cat /proc/[0-9]*/environ 2>/dev/null; true"])))
    const all = (await stage.containers()).map(line => line.split(" ")[0]!)
    check("not in what Docker shows of any container, image, log or event", !has(await docker(["inspect", ...all])) && !has(await docker(["image", "inspect", ...(await docker(["images", "-q", "--filter", "reference=dc-live/*"])).split("\n")])) && !has((await Promise.all(all.map(name => docker(["logs", name])))).join()) && !has(await docker(["events", "--since", "10m", "--until", "0s"])))
    const files = [...new Bun.Glob("**").scanSync({ cwd: stage.home, dot: true, onlyFiles: true })], found = files.filter(name => readFileSync(join(stage.home, name)).includes(secret))
    check("in no file on the disk of the keeper", found.length === 0, `${files.length} files looked through`)
    const memory = [...new Bun.Glob("**").scanSync({ cwd: stage.run, dot: true, onlyFiles: true })].filter(name => readFileSync(join(stage.run, name)).includes(secret))
    check("only in the folder in memory, for that product alone", memory.length > 0 && memory.every(name => name.startsWith("handed/dctest.shop.live-") && (statSync(join(stage.run, name)).mode & 0o077) === 0), memory.join(", "))
    check("the programs do not have it in their command line", !has(await sh("ps", "-eo", "args")))
    check("what the products said is kept while they are there", ["shop", "letters"].every(name => existsSync(join(stage.home, "logs", placeId(name as Product)))))
    await remove("shop")
    await remove("letters")
    check("after closing, nothing of what they said is left", !["shop", "letters"].some(name => existsSync(join(stage.home, "logs", placeId(name as Product)))))
    check("after closing, it is nowhere", [...new Bun.Glob("**").scanSync({ cwd: stage.run, dot: true, onlyFiles: true })].every(name => !readFileSync(join(stage.run, name)).includes(secret)) && !readdirSync(join(stage.home, "sealed")).some(name => name.includes("shop")))
  }

  if (wants("disk")) {
    console.log("\nA disk of 40 MB for the data, and a change that needs 64 MB")
    const image = join(base!, "small.img"), volume = volumeName(placeId("shop"), "shop")
    await sh("truncate", "-s", "40M", image)
    await sh("mkfs.ext4", "-q", "-m", "0", image)
    const loop = await sh("losetup", "-f", "--show", image)
    try {
      await docker(["volume", "create", "--label", `dev.daychain.live.place=${placeId("shop")}`, "--opt", "type=ext4", "--opt", `device=${loop}`, volume])
      await setUp("shop")
      check("live on the small disk", (await stage.goLive(await stage.release("shop", "1", []), `live-${++n}`)).state === "done")
      const v2 = await stage.rehearsed(await stage.release("shop", "2", ["heavy"]))
      check("the rehearsal has more room, so it does not show it", v2.proof.rehearsal!.change.ok)
      let load = visitors("shop")
      await Bun.sleep(500)
      const report = await stage.goLive(v2, `live-${++n}`)
      await Bun.sleep(500)
      let result = await sum("shop", load)
      check("the change does not fit, and everything is as before", report.state === "undone" && (await stage.state("shop")).release === "1" && result.lost === 0 && result.missing === 0, { says: report.says, ...result })
      check("the log says why", (await stage.target.logs(placeId("shop"), { from: null, until: null, words: "", most: 200 }).then(lines => lines.map(line => line.text).join("\n"))).includes("disk is full"))

      console.log("\nThe disk for the copies is full")
      const copies = join(stage.home, "copies", placeId("shop"))
      mkdirSync(copies, { recursive: true })
      await sh("mount", "-t", "tmpfs", "-o", "size=8k,uid=64999,gid=64999,mode=0755", "tmpfs", copies)
      load = visitors("shop")
      const v3 = { ...v2, id: "3" }
      await docker(["tag", v2.image, `dc-live/${FACTORY}.shop:3`])
      const copyless = await stage.goLive({ ...v3, image: `dc-live/${FACTORY}.shop:3` }, `live-${++n}`)
      await Bun.sleep(300)
      result = await sum("shop", load)
      await sh("umount", copies)
      check("without a copy nothing is changed", copyless.state === "undone" && result.lost === 0 && result.missing === 0, { says: copyless.says, ...result })

      console.log("\nThe product fills its own disk")
      const web = containerName(placeId("shop"), "1", "web")
      await docker(["exec", web, "sh", "-c", "head -c 60000000 /dev/zero > data/filler; true"])
      await until("the full disk is seen", 20_000, async () => (await stage.state("shop")).faults.some(fault => fault.kind === "disk"))
      const state = await stage.state("shop"), fault = state.faults.find(one => one.kind === "disk")
      check("a person is told", fault?.did === "called_a_person", fault?.facts.join(" "))
      const refused = await stage.goLive({ ...v3, image: `dc-live/${FACTORY}.shop:3` }, `live-${++n}`)
      check("nothing about the data is changed then", refused.state === "undone" && /is full/.test(refused.says), refused.says)
      await docker(["exec", web, "rm", "data/filler"])
      load = visitors("shop")
      await Bun.sleep(1_000)
      result = await sum("shop", load)
      check("with room again it goes on", result.lost === 0 && result.missing === 0, result)
      await remove("shop")
    } finally { await stage.clean(); await sh("losetup", "-d", loop).catch(() => {}); rmSync(image, { force: true }) }
    check("the small disk is gone", !(await sh("losetup", "-a")).includes("small.img"))
    if (["wall", "trial", "far"].some(wants)) await stage.open()
  }

  if (wants("wall")) {
    console.log("\nWhat a product can reach")
    await setUp("shop")
    await setUp("letters")
    await stage.goLive(await stage.release("shop", "1", [], { hosts: ["example.com"] }), `live-${++n}`)
    await stage.goLive(await stage.release("letters", "1", []), `live-${++n}`)
    const web = containerName(placeId("shop"), "1", "web"), own = (await docker(["inspect", "--format", "{{range .NetworkSettings.Networks}}{{.IPAddress}} {{.Gateway}}{{end}}", web])).split(" "), other = await docker(["inspect", "--format", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}", containerName(placeId("letters"), "1", "web")])
    const gateway = own[0]!.replace(/\d+$/, last => String(Number(last) - (Number(last) % 32) + 1)), host = (await sh("hostname", "-I")).split(" ").find(address => !address.startsWith("10.21"))!
    const reach = async (address: string, port: number) => docker(["exec", web, "node", "-e", `const s=require("net").connect(${port},"${address}");s.setTimeout(1500,()=>{console.log("silent");process.exit()});s.on("connect",()=>{console.log("open");process.exit()});s.on("error",e=>{console.log(e.code);process.exit()})`])
    const ssh = Number((await sh("ss", "-ltnH")).split("\n").map(line => line.trim().split(/\s+/)[3]!).find(address => /^(0\.0\.0\.0|\*|\[::\]):/.test(address))?.split(":").at(-1) ?? 22)
    const tried = { [`the server at its inner address, port ${ssh}`]: await reach(gateway, ssh), [`the server at its real address, port ${ssh}`]: await reach(host, ssh), "another product": await reach(other, 3000), "the internet": await reach("1.1.1.1", 443), itself: await reach("127.0.0.1", 3000) }
    check("only itself", Object.entries(tried).every(([what, how]) => (how === "open") === (what === "itself")), tried)
    const via = (name: string, port = 443) => docker(["exec", web, "node", "-e", `const r=require("http").request({host:"${gateway}",port:3128,method:"CONNECT",path:"${name}:${port}",timeout:8000});r.on("connect",(a)=>{console.log(a.statusCode);process.exit()});r.on("response",a=>{console.log(a.statusCode);process.exit()});r.on("error",e=>{console.log(e.code);process.exit()});r.on("timeout",()=>{console.log("silent");process.exit()});r.end()`])
    const doors = { "example.com": await via("example.com"), "example.org": await via("example.org"), "127.0.0.1": await via("127.0.0.1", ssh) }
    check("through the door only the approved name", doors["example.com"] === "200" && doors["example.org"] !== "200" && doors["127.0.0.1"] !== "200", doors)
    const inside = JSON.parse(await docker(["inspect", "--format", "{{json .HostConfig}}", web])) as { CapDrop: string[]; ReadonlyRootfs: boolean; SecurityOpt: string[]; Privileged: boolean }, who = await docker(["exec", web, "sh", "-c", "id -u; touch /work/x 2>&1; ls /var/run/docker.sock 2>&1; true"])
    check("no rights inside", inside.CapDrop.includes("ALL") && inside.ReadonlyRootfs && !inside.Privileged && inside.SecurityOpt.some(one => one.startsWith("no-new-privileges")) && who.startsWith("1000") && /Read-only/.test(who) && /No such file/.test(who), who.replaceAll("\n", " | "))
    const ports = await sh("ss", "-ltnH"), mine = ports.split("\n").filter(line => line.includes(`:${PORT}`) || line.includes(":3128"))
    check("the front listens on 127.0.0.1 only, the door out only inside", mine.length > 0 && mine.every(line => line.includes("127.0.0.1:") || line.includes(`${RANGE}.`)), mine.map(line => line.trim().split(/\s+/)[3]).join(", "))
    await remove("shop")
    await remove("letters")
  }

  if (wants("trial")) {
    console.log("\nA trial for the owner, with a word, that ends by itself")
    const id = `${FACTORY}.shop.trial-1`, release = await stage.release("shop", "1", []), word = "sunny-garden-42"
    const report = await stage.carry({ do: "trial", id: `trial-${++n}`, place: id, release, settings: {}, until: Date.now() + 8_000, word: wordDigest(word) })
    const ask = (more: Record<string, string> = {}) => fetch(`http://127.0.0.1:${PORT}/`, { headers: { host: `${id}.localhost`, connection: "close", ...more } }).then(async answer => ({ status: answer.status, text: await answer.text() }))
    const without = await ask(), wrong = await ask({ authorization: `Basic ${btoa("x:wrong")}` }), right = await ask({ authorization: `Basic ${btoa(`x:${word}`)}` })
    check("it runs, and only the word opens it", report.state === "done" && without.status === 401 && !without.text.includes("Tomato") && wrong.status === 401 && right.status === 200 && right.text.includes("Tomato"), [report.says, without.status, wrong.status, right.status])
    const ms = await until("it ends by itself", 30_000, async () => !(await stage.containers()).length && (await ask()).status === 404)
    check("it ends by itself, with its data", ms >= 0 && !(await docker(["volume", "ls", "-q", "--filter", `label=dev.daychain.live.place=${id}`])), `${ms} ms`)
  }
  if (wants("far")) {
    console.log("\nA release that comes over a pipe, as from a factory on another machine")
    const door = join(stage.run, "doors", FACTORY, "door.sock"), far = serverTarget({ kind: "server", at: "here" }, lineOver([process.execPath, join(import.meta.dir, "../../bin/keeper.ts"), "line", "--door", door]))
    await setUp("shop")
    const release = await stage.release("shop", "1", []), saved = join(base!, "image.tar"), out = Bun.file(saved).writer(), drop = () => docker(["image", "rm", release.image]).catch(() => {}), there = () => docker(["images", "-q", release.image])
    for await (const part of savedImage(release.image)) { out.write(part); await out.flush() }
    await out.end()
    const stream = () => Bun.file(saved).stream() as ReadableStream<Uint8Array>, size = statSync(saved).size, refused = (work: Promise<unknown>) => work.then(() => "", (error: Error) => error.message)
    await drop()
    check("it says that the image is missing", /not on this server/.test(await refused(far.bring(release, null))))
    const other = await refused(far.bring({ ...release, content: `sha256:${"a".repeat(64)}` }, stream()))
    check("another image under this name is refused and not kept", /not the release that was tried/.test(other) && (await there()) === "", other)
    const half = await refused(far.bring(release, new ReadableStream({ async start(to) { for await (const part of Bun.file(saved).slice(0, size / 2).stream() as unknown as AsyncIterable<Uint8Array>) to.enqueue(part); to.error(new Error("the line broke")) } })))
    check("half an image is refused", /Not all of it could be sent/.test(half) && (await there()) === "", half)
    const began = Date.now()
    await far.bring(release, stream())
    check("the right one arrives with the same content", (await there()) !== "", `${Math.round(size / 1e6)} MB in ${Date.now() - began} ms`)
    rmSync(saved)
    check("and goes live", (await stage.goLive(release, `live-${++n}`)).state === "done" && (await far.state(placeId("shop")))?.release === "1")
    await remove("shop")
  }
  console.log(`\n${checks} checks, ${bad} wrong.`)
} catch (error) { console.error(error); console.error(stage.logs.slice(-20).join("\n")); bad++ } finally { await stage.clean(); rmSync(join(base!, "small.img"), { force: true }) }
process.exit(bad ? 1 : 0)
