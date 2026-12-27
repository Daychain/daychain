// Ten colleagues in ten panes and the talk with the foreman beside them, in a real browser: how fast it starts, what it holds in memory, and whether each
// frame is in time while events come in and somebody types. The limits are in limits.json; over one of them, this fails.
//
//   npm run build && PLAYWRIGHT=<folder of an installed playwright> bun dev/measure.ts [built folder] [seconds]
//
// The factory is a real one with scripted models, the same as `bun dev/mock.ts goals`. MOCK_PORT is the first of three ports. PICTURE names a file for
// a look at what was measured. Playwright is no part of the app, so it is not installed with it. Everything started here is stopped here.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import type { Node } from "../src/bench/tree"
import { makeFactory, type Factory } from "./factory/factory"
import { openFront } from "./factory/front"

const limits = JSON.parse(readFileSync(join(import.meta.dir, "../limits.json"), "utf8")) as Record<string, number>
const built = resolve(process.argv[2] ?? join(import.meta.dir, "../dist"))
const seconds = Number(process.argv[3] ?? 20)
const AGENTS = 10
const PANES = AGENTS + 1
/** Fewer events a second than this are no load. */
const LOAD = 40
/** How often everybody at work is told something before anybody looks, so that there is something to go back through. */
const TOLD = Number(process.env.TOLD ?? 1_500)

if (!existsSync(join(built, "index.html"))) throw new Error(`There is no built app in ${built}. Run "npm run build" first.`)
const from = process.env.PLAYWRIGHT
if (!from) throw new Error("Set PLAYWRIGHT to the folder of an installed playwright.")

// ── The factory and the pages ────────────────────────────────────────────────

const first = Number(process.env.MOCK_PORT ?? 4440)
const service = `http://127.0.0.1:${first}`
const signedIn = { headers: { authorization: "Bearer dev" } }
const pages = () =>
  Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      const { pathname, search } = new URL(request.url)
      if (pathname.startsWith("/api")) return fetch(service + pathname + search, { method: request.method, headers: request.headers, body: request.body, signal: request.signal })
      const file = Bun.file(join(built, pathname === "/" ? "index.html" : pathname))
      return (await file.exists()) ? new Response(file) : new Response(null, { status: 404 })
    },
  })

type Browser = { newContext: (options: object) => Promise<any>; close: () => Promise<void> }
let browser: Browser | null = null
let factory: Factory | null = null
let front: ReturnType<typeof openFront> | null = null
let served: ReturnType<typeof pages> | null = null
const measured: Record<string, number> = {}

try {
  factory = await makeFactory({ name: "Garden", project: "Garden shop", port: first + 2, holds: "goals" })
  front = openFront({ port: first, factory, name: "Garden" })
  served = pages()
  const WS = factory.id
  for (let i = 0; i < TOLD; i++) await factory.tell("load")
  const { items: agents } = (await (await fetch(`${service}/api/v1/projects/${WS}/agents?limit=200`, signedIn)).json()) as { items: { id: string; state: string; goal: string | null; task: string | null }[] }
  const ten = [...agents].sort((a, b) => Number(b.state === "working") - Number(a.state === "working")).slice(0, AGENTS)
  if (ten.length < AGENTS) throw new Error(`There are only ${ten.length} colleagues.`)

  const { chromium } = (await import(join(resolve(from), "index.mjs"))) as { chromium: { launch: () => Promise<Browser> } }
  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 3440, height: 1400 } })
  const kept = { ws: WS, room: "", spaces: { [WS]: { root: grid(WS, ten.map((agent) => agent.id)), active: "p", full: null, trail: [], past: [] } }, closed: [], recent: [] }
  await context.addInitScript((value: string) => {
    if (localStorage.getItem("daychain.token")) return
    localStorage.setItem("daychain.token", "dev")
    localStorage.setItem("daychain.f/here/bench", value)
  }, JSON.stringify(kept))

  const page = await context.newPage()
  // The first visit fills the cache, as every later start of the app has it.
  await page.goto(`${served.url.href}#/w/${WS}/c/foreman`)
  await page.waitForTimeout(1500)
  /** Everybody has a name above their work, and nothing is still a grey shape. */
  const THERE = `(() => { const all = [...document.querySelectorAll("[data-pane]")]; return all.length === ${PANES} && all.every((pane) => pane.querySelector("h1, h2")) && !document.querySelector(".skeleton, [aria-busy=true]") })()`
  const starts: number[] = []
  for (let i = 0; i < 5; i++) {
    await page.reload({ waitUntil: "commit" })
    await page.waitForFunction(THERE, null, { polling: "raf", timeout: 15_000 })
    starts.push(await page.evaluate("performance.now()"))
    if (process.env.VERBOSE) console.log(await page.evaluate(`JSON.stringify({ now: performance.now(), paint: performance.getEntriesByType("paint").map((e) => [e.name, e.startTime]), last: Math.max(...performance.getEntriesByType("resource").map((e) => e.responseEnd)), calls: performance.getEntriesByType("resource").filter((e) => e.name.includes("/api/")).length })`))
  }
  measured.start_ms = middle(starts)

  const cdp = await context.newCDPSession(page)
  await cdp.send("Performance.enable")
  const heap = async () => {
    await cdp.send("HeapProfiler.collectGarbage")
    return ((await cdp.send("Runtime.getHeapUsage")).usedSize as number) / 1_048_576
  }
  const busy = async () => {
    const { metrics } = (await cdp.send("Performance.getMetrics")) as { metrics: { name: string; value: number }[] }
    return metrics.find((each) => each.name === "TaskDuration")!.value
  }
  const began = await heap()
  await page.evaluate(`{
    let last = performance.now()
    window.frames = []
    const next = (now) => (window.frames.push(now - last), (last = now), requestAnimationFrame(next))
    requestAnimationFrame(next)
  }`)
  // Somebody types to the foreman the whole time.
  const field = page.locator("textarea:enabled").first()
  await field.click()
  // What the service really sends in that time: without a load the numbers would say nothing.
  let events = 0
  const listener = new AbortController()
  const heard = (async () => {
    const { body } = await fetch(`${service}/api/v1/events`, { ...signedIn, signal: listener.signal })
    const text = new TextDecoder()
    for await (const chunk of body!) events += text.decode(chunk).split("\ndata:").length - 1
  })().catch(() => {})
  let told = true
  const telling = (async () => {
    while (told) await Promise.all([factory.tell("load"), Bun.sleep(1000 / (LOAD / 2))])
  })()
  const [work, since] = [await busy(), Date.now()]
  const keys: number[] = []
  while (Date.now() - since < seconds * 1000) {
    const at = performance.now()
    await page.keyboard.type("a")
    await page.evaluate("new Promise((done) => requestAnimationFrame(done))")
    keys.push(performance.now() - at)
    await page.waitForTimeout(100)
  }
  const took = (Date.now() - since) / 1000
  measured.script_share = ((await busy()) - work) / took
  told = false
  await telling
  listener.abort()
  await heard
  console.log(`      ${(events / took).toFixed(0)} events a second for ${took.toFixed(0)} seconds`)
  if (events / took < LOAD) throw new Error(`The service sent fewer than ${LOAD} events a second: that is no load to measure under.`)
  const frames = (await page.evaluate("window.frames")) as number[]
  measured.frame_p95_ms = part(frames.slice(2), 0.95)
  measured.slow_frames_share = frames.filter((each) => each > 34).length / frames.length
  measured.key_p95_ms = part(keys, 0.95)
  measured.heap_mb = await heap()
  measured.heap_growth_mb = measured.heap_mb - began
  if (process.env.PICTURE) await page.screenshot({ path: process.env.PICTURE })
  // Then somebody goes back through everything that was said, part by part. What is far away must not stay on the page.
  await context.newPage().then(async (reader: any) => {
    await reader.setViewportSize({ width: 1440, height: 900 })
    // Everybody is told things at their task, so the longest talk is the one about a task that somebody works on.
    const busy = ten.find((each) => each.state === "working" && each.goal && each.task)
    if (!busy) throw new Error("Nobody works on a task, so there is no long talk to go back through.")
    await reader.goto(`${served!.url.href}#/w/${WS}/c/${encodeURIComponent(`thread:${busy.goal}/${busy.task}`)}`)
    const list = ".goal-body:has(.talk)"
    await reader.waitForSelector(list, { timeout: 15_000 })
    const walk = await context.newCDPSession(reader)
    const held = async () => {
      await walk.send("HeapProfiler.collectGarbage")
      return ((await walk.send("Runtime.getHeapUsage")).usedSize as number) / 1_048_576
    }
    const before = await held()
    // Small steps are one line together. Somebody who wants to know opens it, and then it is long.
    await reader.getByRole("button", { name: /^\d+ steps on/ }).last().click()
    await reader.evaluate(`{ const at = document.querySelector("${list}"); at.scrollTop = at.scrollHeight }`)
    const count = () => reader.evaluate("document.querySelectorAll('.talk *').length") as Promise<number>
    const look = () => reader.evaluate(`(() => { const at = document.querySelector("${list}"); return { top: at.scrollTop, all: at.scrollHeight } })()`) as Promise<{ top: number; all: number }>
    let most = 0, read = 0
    for (let i = 0; i < 600; i++) {
      await reader.evaluate(`{ const at = document.querySelector("${list}"); at.scrollTop = Math.max(0, at.scrollTop - 2000) }`)
      await reader.waitForTimeout(25)
      if (i % 10 === 0) most = Math.max(most, await count())
      const at = await look()
      read = Math.max(read, at.all)
      // The next part is asked for as soon as the beginning comes near. When nothing comes any more, this was the first word.
      if (at.top < 240 && (await reader.waitForTimeout(600), (await look()).all === at.all)) break
    }
    measured.back_nodes = most
    measured.back_heap_mb = (await held()) - before
    console.log(`      went back over ${Math.round(read / 900)} screens of messages`)
    if (process.env.PICTURE) await reader.screenshot({ path: process.env.PICTURE.replace(/(\.png)?$/, "-back.png") })
    if (read < 900 * 40) throw new Error("There was too little history to go back through: that says nothing.")
    await reader.close()
  })
  const panes = await page.locator("[data-pane]").count()
  if (panes !== PANES) throw new Error(`${panes} panes were shown instead of ${PANES}.`)
} finally {
  await browser?.close()
  served?.stop(true)
  await front?.stop()
  await factory?.stop()
}

const size = (ending: string) => readdirSync(join(built, "assets")).filter((name) => name.endsWith(ending)).reduce((all, name) => all + statSync(join(built, "assets", name)).size, 0) / 1000
// What a start waits for is what the page itself names. The rest comes when it is opened.
const start = [...readFileSync(join(built, "index.html"), "utf8").matchAll(/(?:src|href)="\/?(assets\/[^"]+\.js)"/g)].reduce((all, [, name]) => all + statSync(join(built, name!)).size, 0) / 1000
measured.js_kb = start
measured.js_later_kb = size(".js") - start
measured.css_kb = size(".css")

let over = false
for (const [name, limit] of Object.entries(limits)) {
  const value = measured[name]
  const bad = value === undefined || value > limit
  over ||= bad
  console.log(`${bad ? "OVER" : "ok  "}  ${name.padEnd(18)} ${value === undefined ? "not measured" : value.toFixed(value < 1 ? 3 : 1).padStart(8)}  of at most ${limit}`)
}
process.exit(over ? 1 : 0)

/** The talk, and five columns of two panes with one colleague in each. */
function grid(ws: string, ids: string[]): Node {
  const pane = (id: string, i: number): Node => ({ type: "pane", id: `p${i}`, role: "talk", tabs: [{ uid: `t${i}`, ws, id: `colleague:${id}` }], active: `t${i}` })
  const columns = Array.from({ length: Math.ceil(ids.length / 2) }, (_, i): Node => ({ type: "split", id: `s${i}`, way: "column", parts: [pane(ids[i * 2]!, i * 2), pane(ids[i * 2 + 1]!, i * 2 + 1)], sizes: [0.5, 0.5] }))
  const talk: Node = { type: "pane", id: "p", role: "talk", tabs: [{ uid: "t", ws, id: "foreman" }], active: "t" }
  return { type: "split", id: "s", way: "row", parts: [talk, ...columns], sizes: Array(columns.length + 1).fill(1 / (columns.length + 1)) }
}
function part(values: number[], share: number): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length * share)] ?? Infinity
}
function middle(values: number[]): number {
  return part(values, 0.5)
}
