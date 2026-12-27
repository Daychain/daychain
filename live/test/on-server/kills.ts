// Ends the keeper at every point of every kind of order, with visitors and orders
// coming in all the while. After each one there has to be exactly one release, the
// right one, with every order that a customer was told "yes" about.
//   kills.ts <base> [change|beside|back|data|fail|first|slow|random ...]

import { LIVE_STEPS } from "../../contract"
import type { OrderReport, Release } from "../../contract"
import { FACTORY, kept, openStage, PERSON, type Product, visitors } from "./stage"

const [base, ...chosen] = process.argv.slice(2), wants = (name: string) => !chosen.length || chosen.includes(name)
const POINTS = [...LIVE_STEPS.flatMap(step => [`${step}:begun`, `${step}:done`]), "hold:shown", "copy:made", "change:running", "change:restored", "switch:written", "rest:stopped"]
const UNDO = ["undo:begun", "undo:cleared", "undo:restored", "undo:written", "undo:done"]

const stage = await openStage(base!)
let bad = 0, all = 0, lostAll = 0, cases = 0
type Want = { state: OrderReport["state"]; release: string; containers: string[] }

async function one(title: string, product: Product, point: string | null, order: () => Promise<OrderReport>, want: Want): Promise<void> {
  const before = stage.starts
  if (point) await stage.dieAt(point)
  const load = visitors(product)
  await Bun.sleep(200)
  const began = performance.now(), report = await order(), took = Math.round(performance.now() - began)
  await Bun.sleep(200)
  const { all: asked, lost, taken, longest } = await load.stop(), containers = await stage.containers(), mine = containers.filter(line => line.includes(`${product}.live`) && !line.includes("-data-") && line.endsWith("running")).map(line => line.split(" ")[0]!), state = await stage.state(product), there = await kept(product, containers), missing = taken.filter(name => !there.has(name))
  const expected = want.containers.map(name => `dc-live-${FACTORY}.${product}.live-${name}`), wrong: string[] = []
  if (report.state !== want.state) wrong.push(`the order is ${report.state}: ${report.says}`)
  if (state.release !== want.release) wrong.push(`release ${state.release} is live`)
  if (mine.join() !== expected.sort().join()) wrong.push(`running: ${mine.join(", ")}`)
  if (containers.some(line => /helper|owner|-change |\.try/.test(line))) wrong.push(`left over: ${containers.join(", ")}`)
  if (missing.length) wrong.push(`${missing.length} orders are gone`)
  if (lost.length) wrong.push(`${lost.length} requests lost (${[...new Set(lost.map(visit => `${visit.status} ${visit.why}`))].slice(0, 2).join("; ")})`)
  if (point && stage.starts - before < 2) wrong.push("it was never killed there")
  cases++
  all += asked
  lostAll += lost.length
  if (wrong.length) bad++
  console.log(`${wrong.length ? "WRONG" : "ok   "} ${title.padEnd(9)} ${(point ?? "not killed").padEnd(16)} ${String(took).padStart(6)} ms  ${String(asked).padStart(4)} asked, ${lost.length} lost, ${taken.length} orders kept, longest ${longest} ms ${wrong.join(" | ")}`)
}
let n = 0
const setUp = async (product: Product) => {
  await stage.carry({ do: "settings", id: `place-${product}-${++n}`, place: `${FACTORY}.${product}.live`, to: stage.place(product), by: PERSON })
  return stage.release(product, "1", [])
}
const live = (release: Release) => stage.goLive(release, `live-${++n}`)
/** What is started for the n-th time has a number behind it. So the wanted names are worked out from what was there. */
const runName = new Map<string, number>()
const next = (release: string) => { const times = (runName.get(release) ?? 0) + 1; runName.set(release, times); return times > 1 ? `${release}-${times}` : release }

try {
  await stage.open()
  if (wants("change") || wants("back") || wants("fail") || wants("random")) {
    const v1 = await setUp("shop")
    await live(v1)
    const v2 = await stage.rehearsed(await stage.release("shop", "2", ["search"])), v3 = await stage.release("shop", "3", ["silent"])
    if (wants("change")) for (const point of [null, ...POINTS.filter(point => point !== "change:restored")]) {
      const run = next("2")
      await one("change", "shop", point, () => live(v2), { state: "done", release: "2", containers: [`${run}-web`] })
      await stage.goBack("shop", `b-${++n}`)
    }
    if (wants("back")) for (const point of [null, ...POINTS.filter(point => !/copy:made|change:r/.test(point))]) {
      next("2")
      await live(v2)
      await one("back", "shop", point, () => stage.goBack("shop", `b-${++n}`), { state: "done", release: "1", containers: ["1-web"] })
    }
    // The change is made on purpose, then the new one does not start. All of it has to be taken back.
    if (wants("fail")) for (const point of [null, ...POINTS.filter(point => /^(check|room|hold|copy|change|start|ready):(begun|shown|made|running)$/.test(point)), ...UNDO]) {
      const failing = { ...v3, data: { kind: "adds" as const, says: ["made up"], loses: [] }, proof: { ...v3.proof, rehearsal: v2.proof.rehearsal } }
      await one("fail", "shop", point, () => live(failing), { state: "undone", release: "1", containers: ["1-web"] })
    }
    if (wants("random")) for (let i = 0; i < 25; i++) {
      const run = next("2"), after = Math.round(Math.random() * 2600)
      setTimeout(() => stage.kill(), 200 + after)
      if (i % 3 === 0) setTimeout(() => stage.kill(), 200 + after + 900 + Math.round(Math.random() * 1200))
      await one(`random${i % 3 ? "" : " x2"}`, "shop", null, () => live(v2), { state: "done", release: "2", containers: [`${run}-web`] })
      await stage.goBack("shop", `b-${++n}`)
    }
    await stage.carry({ do: "remove", id: `r-${++n}`, place: `${FACTORY}.shop.live`, by: PERSON })
  }
  if (wants("data")) {
    runName.clear()
    await stage.carry({ do: "settings", id: `place-shop-${++n}`, place: `${FACTORY}.shop.live`, to: stage.place("shop"), by: PERSON })
    const v1 = await stage.release("shop", "1", [])
    await live(v1)
    const v6 = await stage.rehearsed(await stage.release("shop", "6", ["rename"]))
    console.log(`      the change is seen as "${v6.data.kind}": ${v6.data.says.join(" ")}`)
    for (const point of [null, ...POINTS.filter(point => !/change:running/.test(point))]) {
      const load = visitors("shop", { mark: `early${++n}` })
      await Bun.sleep(300)
      const early = (await load.stop()).taken
      next("6")
      const there = await live(v6)
      if (there.state !== "done") throw new Error(JSON.stringify(there))
      // Whatever came in before the change has to be there afterwards. What came in later is set aside, so it is not looked for here.
      await stage.dieAt(point ?? "never")
      const later = visitors("shop", { mark: `later${++n}` })
      await Bun.sleep(150)
      const report = await stage.goBack("shop", `b-${++n}`, true)
      await Bun.sleep(150)
      const { all: asked, lost, longest } = await later.stop(), state = await stage.state("shop"), containers = await stage.containers(), has = await kept("shop", containers), missing = early.filter(name => !has.has(name)), copies = (await stage.target.copies(`${FACTORY}.shop.live`)).filter(copy => copy.why === "before_restore").length
      const right = report.state === "done" && state.release === "1" && !missing.length && containers.join() === "dc-live-dctest.shop.live-1-web running" && !lost.length
      cases++
      all += asked
      lostAll += lost.length
      if (!right) bad++
      console.log(`${right ? "ok   " : "WRONG"} data      ${(point ?? "not killed").padEnd(16)} ${early.length} early orders, ${missing.length} missing, ${copies} set aside, ${asked} asked, ${lost.length} lost, longest ${longest} ms ${right ? "" : `${report.state} ${report.says} ${containers.join()}`}`)
    }
    await stage.carry({ do: "remove", id: `r-${++n}`, place: `${FACTORY}.shop.live`, by: PERSON })
  }
  if (wants("beside")) {
    runName.clear()
    const v1 = await setUp("letters")
    await live(v1)
    const v2 = await stage.rehearsed(await stage.release("letters", "2", ["stamps"]))
    console.log(`      the change is seen as "${v2.data.kind}": ${v2.data.says.join(" ")}`)
    for (const point of [null, ...POINTS.filter(point => !/^hold:shown|change:restored/.test(point))]) {
      const run = next("2")
      await one("beside", "letters", point, () => live(v2), { state: "done", release: "2", containers: [`${run}-web`, `${run}-worker`] })
      await stage.goBack("letters", `b-${++n}`)
    }
    await stage.carry({ do: "remove", id: `r-${++n}`, place: `${FACTORY}.letters.live`, by: PERSON })
  }
  // Visitors read the page before, during and after the crash, and nothing else. The version before rests, ready to come back.
  if (wants("slow")) {
    runName.clear()
    await live(await setUp("shop"))
    const v2 = await stage.rehearsed(await stage.release("shop", "2", ["slow"]))
    for (const point of ["hold:shown", "change:running", "start:begun", "start:done", "ready:begun", "switch:written", "rest:begun"]) {
      const run = next("2"), before = stage.starts
      await stage.dieAt(point)
      const load = visitors("shop")
      await Bun.sleep(200)
      const report = await live(v2)
      await Bun.sleep(200)
      const { all: asked, lost, taken, longest } = await load.stop(), containers = await stage.containers(), there = await kept("shop", containers), missing = taken.filter(name => !there.has(name)).length, other = lost.filter(visit => visit.status !== 503 || !/back in a moment/i.test(visit.why)), right = report.state === "done" && containers.join() === `dc-live-${FACTORY}.shop.live-1-web exited,dc-live-${FACTORY}.shop.live-${run}-web running` && !missing && !other.length && stage.starts - before >= 2
      cases++
      all += asked
      lostAll += other.length
      if (!right) bad++
      console.log(`${right ? "ok   " : "WRONG"} slow      ${point.padEnd(16)} ${asked} asked, ${lost.length} read the page, ${other.length} lost${other.length ? ` (${[...new Set(other.map(visit => `${visit.status} ${visit.why}`))].slice(0, 2).join("; ")})` : ""}, ${taken.length} orders, ${missing} missing, longest ${longest} ms ${right ? "" : `${report.state} ${report.says} ${containers.join()}`}`)
      await stage.goBack("shop", `b-${++n}`)
    }
    await stage.carry({ do: "remove", id: `r-${++n}`, place: `${FACTORY}.shop.live`, by: PERSON })
  }
  if (wants("first")) for (const point of POINTS.filter(point => !/^hold:shown|copy:made|change:restored/.test(point))) {
    const v1 = await setUp("shop")
    await stage.dieAt(point)
    const report = await live(v1), containers = await stage.containers(), right = report.state === "done" && containers.join() === "dc-live-dctest.shop.live-1-web running"
    cases++
    if (!right) bad++
    console.log(`${right ? "ok   " : "WRONG"} first     ${point.padEnd(16)} ${right ? "" : `${report.state} ${report.says} ${containers.join()}`}`)
    const gone = await stage.carry({ do: "remove", id: `r-${++n}`, place: `${FACTORY}.shop.live`, by: PERSON })
    if (gone.state !== "done") throw new Error(JSON.stringify(gone))
  }
  console.log(`\n${cases} cases, ${bad} wrong. ${all} requests, ${lostAll} lost.`)
} catch (error) { console.error(error); console.error(stage.logs.slice(-30).join("\n")); bad++ } finally { await stage.clean() }
process.exit(bad ? 1 : 0)
