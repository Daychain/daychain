// Several visitors, a phone, another day, time that goes by and coming back,
// in a real browser and with a product on this machine.

import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Assertion, Computer } from "../../src/computer/contract.ts"
import { run } from "../../src/validate/user-testing.ts"
import { browserReady, hostedProduct, refOf, type Script, scriptedTester, web } from "./support.ts"

const root = mkdtempSync(join(tmpdir(), "daychain-visitors-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** A booking page that lives by the clock of its computer, and says what the browser believes. */
function shop() {
  let away = 0
  const booked: string[] = [], agents: string[] = []
  const { computer, stop } = hostedProduct(async request => {
    const { pathname } = new URL(request.url), at = new Date(Date.now() + away), heads = new Headers({ date: at.toUTCString(), "content-type": "text/html" })
    agents.push(request.headers.get("user-agent") ?? "")
    if (pathname === "/book") { booked.push(await request.text()); return Response.redirect("/", 303) }
    // One that ends with the browser, one that lasts an hour and one that lasts a year.
    if (pathname === "/sign-in") { for (const [name, rest] of [["visit", ""], ["hour", "; Max-Age=3600"], ["year", "; Max-Age=31536000"]]) heads.append("set-cookie", `${name}=1; Path=/${rest}`); return new Response("<p>Signed in</p>", { headers: heads }) }
    return new Response(`<!doctype html><meta name="viewport" content="width=device-width"><title>Barber</title>
      <p>Taken: ${booked.length ? "10:00" : "nothing"}</p><p>Known by: ${request.headers.get("cookie") ?? "nothing"}</p>
      <button onclick="fetch('/book',{method:'POST',body:'10:00'}).then(()=>location.reload())">Book 10:00</button>
      <p id="today"></p><p id="wide"></p><p id="late"></p><p id="kept"></p>
      <script>
        today.textContent = "Here it is " + new Date().toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit" })
        wide.textContent = "Wide " + innerWidth + ", touch " + (navigator.maxTouchPoints > 0)
        setTimeout(() => (late.textContent = "Your time ran out"), 30 * 60000)
        kept.textContent = "Kept " + (localStorage.getItem("name") ?? "nothing"); localStorage.setItem("name", "Ana")
      </script>`, { headers: heads })
  }, { clock: { set: async offset => { away = offset() }, pass: async ms => (away += ms), programs: async () => [{ name: "web", why: null }] } })
  return { computer, stop, agents }
}

let runs = 0
async function tried(computer: Computer, assertion: Assertion, script: Script) {
  let wrong: unknown = null
  const result = await run([assertion], computer, { tester: scriptedTester(async (use, brief) => { try { await script(use, brief) } catch (error) { wrong = error } }), revision: "r", evidenceRoot: join(root, `run${++runs}`), commands: {}, secrets: {}, limits: { minutes: 2, steps: 40, usd: 1 }, zone: "Asia/Tokyo" })
  if (wrong) throw wrong
  return { ...result, verdict: result.verdicts[0]!, dir: join(root, `run${runs}`, result.id) }
}
/** The page as it is, without what the answer says is gone from it. */
const present = (text: string): string => text.replace(/^ +Gone: .*\n/gm, "")
const two: NonNullable<Assertion["given"]>["visitors"] = [{ name: "Anna", on: "phone" }, { name: "Ben", on: "computer" }]

describe.skipIf(!browserReady)("in the browser", () => {
  test("each visitor has a browser of their own, and every tool asks who does it", async () => {
    const { computer, stop, agents } = shop(), texts: Record<string, string> = {}
    const { verdict, evidence } = await tried(computer, web({ behaviour: "Anna books 10:00. Ben then sees that it is taken.", requires: ["screenshot"], given: { visitors: two } }), async (use, brief) => {
      texts["brief"] = brief
      texts["nobody"] = (await use("go", { path: "/" })).text
      const anna = (await use("go", { as: "Anna", path: "/" })).text
      texts["anna"] = anna
      texts["ben"] = (await use("go", { as: "Ben", path: "/" })).text
      await use("screenshot", { as: "Anna", shows: "Anna can book 10:00" })
      texts["booked"] = (await use("click", { as: "Anna", ref: refOf(anna, 'button "Book 10:00"') })).text
      texts["taken"] = (await use("go", { as: "Ben", path: "/" })).text
      await use("screenshot", { as: "Ben", shows: "Ben sees that it is taken" })
      await use("record_verdict", { result: "pass", observed: "Anna booked and Ben saw it." })
    })
    stop()
    expect(texts["brief"]).toContain("Anna on a phone, Ben at a computer")
    expect(texts["nobody"]).toContain("as")
    expect(texts["anna"]).toMatch(/^Anna: /)
    expect(texts["anna"]).toContain("Wide 390, touch true")
    expect(texts["ben"]).toContain("Wide 1000, touch false")
    expect(texts["booked"]).toContain("Taken: 10:00")
    expect(texts["taken"]).toContain("Taken: 10:00")
    // What Anna's browser remembers is not in Ben's.
    expect(texts["ben"]).toContain("Kept nothing")
    expect(texts["taken"]).toContain("Kept Ana")
    expect(agents.some(agent => /Android/.test(agent) && !/Headless/.test(agent))).toBe(true)
    expect(verdict).toMatchObject({ result: "pass" })
    expect(evidence.filter(({ kind }) => kind === "screenshot").map(({ note }) => note.split(":")[0])).toEqual(["Anna", "Ben"])
  }, 90_000)

  test("two visitors click at the same moment, and what goes wrong only then is seen", async () => {
    // It looks whether the time is free and writes it down a moment later. Whoever comes in between gets it as well.
    const taken: string[] = [], { computer, stop } = hostedProduct(async request => {
      if (new URL(request.url).pathname !== "/book") return new Response("<!doctype html><title>Barber</title><form method=post action=/book><button>Book 10:00</button></form>", { headers: { "content-type": "text/html" } })
      const free = !taken.length
      await Bun.sleep(1_000)
      if (free) taken.push("10:00")
      return new Response(`<!doctype html><title>Barber</title><p>${free ? "It is yours" : "Somebody was first"}</p>`, { headers: { "content-type": "text/html" } })
    })
    const said: Record<string, string> = {}
    const { verdict } = await tried(computer, web({ behaviour: "Anna and Ben click at the same moment. One of them gets 10:00 and the other is told that it is gone.", requires: ["screenshot"], given: { visitors: two } }), async use => {
      const button = async (as: string) => ({ as, ref: refOf((await use("go", { as, path: "/" })).text, 'button "Book 10:00"') }), anna = await button("Anna"), ben = await button("Ben")
      said["twice"] = (await use("click_together", { clicks: [anna, anna] })).text
      said["alone"] = (await use("click_together", { clicks: [anna] })).text
      said["both"] = (await use("click_together", { clicks: [anna, ben] })).text
      await use("screenshot", { as: "Ben", shows: "Ben got it too" })
      await use("record_verdict", { result: "fail", observed: "Both were told that it is theirs." })
    })
    stop()
    expect(said["twice"]).toContain("name each of them once")
    expect(said["alone"]).not.toContain("They clicked")
    expect(said["both"]).toContain("They clicked at the same moment.\nAnna: ")
    expect(said["both"]!.match(/It is yours/g)).toHaveLength(2)
    expect(taken).toHaveLength(2)
    expect(verdict.result).toBe("fail")
  }, 60_000)

  test("one visitor on a phone needs no name", async () => {
    const { computer, stop } = shop()
    let page = "", brief = ""
    await tried(computer, web({ behaviour: "Anna opens the page on her phone and sees which times are free.", given: { visitors: [two[0]!] } }), async (use, said) => { brief = said; page = (await use("go", { path: "/" })).text })
    stop()
    expect(brief).toContain("You are Anna, on a phone.")
    expect(page).toContain("Wide 390, touch true")
  }, 60_000)

  test("the page lives on the agreed day, in the zone of its people, and time goes by for it too", async () => {
    const { computer, stop } = shop(), pages: string[] = []
    let went = ""
    const { verdict, dir, evidence } = await tried(computer, web({ behaviour: "31 minutes later the page says that the time ran out.", requires: ["screenshot"], given: { now: "Tuesday 08:30" } }), async use => {
      await use("go", { path: "/sign-in" })
      pages.push(present((await use("go", { path: "/" })).text))
      went = (await use("let_time_pass", { minutes: 31 })).text
      pages.push((await use("look")).text)
      await use("screenshot", { shows: "The time ran out" })
      pages.push(present((await use("go", { path: "/" })).text))
      await use("let_time_pass", { minutes: 40 })
      pages.push(present((await use("go", { path: "/" })).text))
      await use("screenshot", { shows: "It is later" })
      await use("record_verdict", { result: "pass", observed: "It ran out." })
    })
    stop()
    expect(pages[0]).toMatch(/Here it is Tuesday,? (?:at )?08:3[0-2]/)
    expect(pages[0]).not.toContain("Your time ran out")
    expect(went).toMatch(/^31 minutes went by\. Now it is Tuesday \d+ \w+ 20\d\d, 09:0[1-4]\./)
    // The page that stayed open noticed it by itself.
    expect(pages[1]).toContain("Your time ran out")
    expect(pages[2]).toMatch(/Here it is Tuesday,? (?:at )?09:0[1-4]/)
    // Seventy-one minutes: the hour is over and the year is not.
    expect(pages[2]).toContain("hour=1")
    expect(pages[3]).not.toContain("hour=1")
    expect(pages[3]).toContain("year=1")
    expect(verdict).toMatchObject({ result: "pass" })
    expect(evidence.length).toBeGreaterThan(1)
    expect(JSON.parse(readFileSync(join(dir, "index.json"), "utf8")).worlds["VAL-TEST-001"].now).toMatchObject({ asked: "Tuesday 08:30", zone: "Asia/Tokyo" })
  }, 90_000)

  test("coming back keeps what a browser keeps, and a new browser keeps nothing", async () => {
    const { computer, stop } = shop(), pages: string[] = []
    await tried(computer, web({ behaviour: "Who comes back is still known." }), async use => {
      await use("go", { path: "/sign-in" })
      await use("go", { path: "/" })
      await use("come_back")
      pages.push(present((await use("go", { path: "/" })).text))
      await use("new_browser")
      pages.push(present((await use("go", { path: "/" })).text))
    })
    stop()
    expect(pages[0]).toContain("year=1")
    expect(pages[0]).not.toContain("visit=1")
    expect(pages[0]).toContain("Kept Ana")
    expect(pages[1]).toContain("Known by: nothing")
    expect(pages[1]).toContain("Kept nothing")
  }, 60_000)

  test("without a day of its own nobody can let time go by", async () => {
    const { computer, stop } = shop()
    let answer = ""
    await tried(computer, web(), async use => { answer = (await use("let_time_pass", { minutes: 5 })).text })
    stop()
    expect(answer).toContain("There is no such tool")
  }, 60_000)
})
