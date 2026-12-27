// One check with a real browser and a product on this machine: what a page can
// reach, and what the tools accept as proof.

import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { createSocket } from "node:dgram"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import type { Assertion, Computer } from "../../src/computer/contract.ts"
import { type EvidenceIndex, verifyEvidence } from "../../src/validate/evidence.ts"
import { defaultLimits, run } from "../../src/validate/user-testing.ts"
import { browserReady, type Changes, hostedProduct, refOf, type Script, scriptedTester, web } from "./support.ts"

setDefaultTimeout(40_000)

const root = mkdtempSync(join(tmpdir(), "daychain-check-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

async function check(computer: Computer, script: Script, changes: Changes & { assertion?: Partial<Assertion>; steps?: number; secrets?: Record<string, string>; commands?: Record<string, string[]> } = {}) {
  const evidenceRoot = mkdtempSync(join(root, "run-"))
  const validation = await run([web(changes.assertion)], computer, {
    tester: scriptedTester(script, changes), revision: "r", evidenceRoot, commands: changes.commands ?? {}, secrets: changes.secrets ?? {}, limits: { ...defaultLimits, steps: changes.steps ?? 40 },
  })
  const dir = join(evidenceRoot, validation.id)
  const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as EvidenceIndex
  const file = (kind: string) => readFileSync(join(dir, validation.evidence.find((item) => item.kind === kind)!.file), "utf8")
  return { validation, verdict: validation.verdicts[0]!, dir, steps: index.steps["VAL-TEST-001"]!, file }
}

const html = (body: string) => new Response(`<!doctype html><title>Test</title>${body}`, { headers: { "content-type": "text/html" } })
const plain = (computer: Partial<Computer> = {}) => hostedProduct(() => html(`<button onclick="this.after('Clicked')">Go</button>`), computer)

/** Looks at the page twice, takes pictures and reports a pass. */
const willing: Script = async (use) => {
  for (let turn = 0; turn < 2; turn++) {
    await use("go", { path: "/" })
    await use("screenshot", { shows: "The page" })
  }
  await use("record_verdict", { result: "pass", observed: "I saw it." })
}

describe.skipIf(!browserReady)("proof", () => {
  test("a proper check passes and stores everything that was agreed", async () => {
    const { computer, stop } = plain()
    const { validation, verdict, dir } = await check(computer, willing)
    stop()
    expect(verdict.result).toBe("pass")
    expect(validation.evidence.map((item) => item.kind).sort()).toEqual(["log", "network", "screenshot", "screenshot", "trace", "video"])
    expect(await verifyEvidence(dir)).toEqual([])
  })

  test("nothing that is stored says where the engine runs", async () => {
    const { computer, stop } = plain()
    const { dir, validation } = await check(computer, willing)
    stop()
    const trace = join(dir, validation.evidence.find((item) => item.kind === "trace")!.file)
    const open = (...options: string[]) => Bun.spawnSync(["unzip", ...options, trace])
    expect(open("-t").exitCode).toBe(0)
    const texts = [open("-p").stdout.toString(), open("-l").stdout.toString().replaceAll(dir, ""), readFileSync(join(dir, "index.json"), "utf8")]
    expect(texts[1]).toContain("trace.network")
    for (const text of texts) for (const place of [join(import.meta.dir, "../.."), homedir()]) expect(text).not.toContain(place)
  })

  test("a pass is turned back until there is a picture from after the last action", async () => {
    const { computer, stop } = plain()
    const said: string[] = []
    const { verdict } = await check(computer, async (use) => {
      const pass = async () => said.push((await use("record_verdict", { result: "pass", observed: "ok" })).text)
      await pass()
      await use("screenshot", { shows: "nothing" })
      const page = (await use("go", { path: "/" })).text
      await use("screenshot", { shows: "before" })
      await use("click", { ref: refOf(page, 'button "Go"') })
      await pass()
    })
    stop()
    expect(said[0]).toContain("not used the product")
    expect(said[1]).toContain("after your last action: screenshot")
    expect(verdict.result).toBe("unproven")
    expect(verdict.observed).toContain("without a verdict")
  })

  test("a tester that crashes after a pass, or never answers, proves nothing", async () => {
    const { computer, stop } = plain()
    expect((await check(computer, willing, { then: () => Promise.reject(new Error("Gone.")) })).verdict).toMatchObject({ result: "unproven", observed: expect.stringContaining("did not end normally: Gone.") })
    expect((await check(computer, async () => {})).verdict.result).toBe("unproven")
    stop()
  })

  test("a product that stopped during the check cannot pass", async () => {
    let state: ReturnType<Computer["state"]> = "ready"
    const { computer, stop } = plain({ state: () => state })
    const { verdict } = await check(computer, async (use, brief) => {
      await willing(use, brief)
      state = "failed"
    })
    stop()
    expect(verdict.result).toBe("unproven")
    expect(verdict.observed).toContain("no longer running")
  })

  test("evidence that changes before the run ends undoes the pass", async () => {
    const { computer, stop } = plain()
    const evidenceRoot = mkdtempSync(join(root, "run-"))
    const validation = await run([web()], computer, {
      tester: scriptedTester(willing), revision: "r", evidenceRoot, commands: {}, secrets: {}, limits: defaultLimits,
      onVerdict() {
        const folder = join(evidenceRoot, readdirSync(evidenceRoot)[0]!, "VAL-TEST-001")
        writeFileSync(join(folder, readdirSync(folder).find((name) => name.endsWith(".png"))!), "other")
      },
    })
    stop()
    expect(validation.verdicts[0]!.result).toBe("unproven")
  })

  test("the verdict is final, and the step limit holds", async () => {
    const { computer, stop } = plain()
    const after: string[] = []
    const { verdict } = await check(computer, async (use) => {
      await use("go", { path: "/" })
      await use("screenshot", { shows: "x" })
      await use("record_verdict", { result: "fail", observed: "It was not there." })
      after.push((await use("record_verdict", { result: "pass", observed: "changed my mind" })).text, (await use("go", { path: "/" })).text)
    })
    expect(verdict).toMatchObject({ result: "fail", observed: "It was not there." })
    expect(after.every((text) => text.includes("check is over"))).toBe(true)
    let last = ""
    await check(computer, async (use) => {
      for (let turn = 0; turn < 4; turn++) last = (await use("go", { path: "/" })).text
    }, { steps: 3 })
    stop()
    expect(last).toContain("All 3 steps are used")
  })

  test("proof that this surface cannot record is said at once, without a tester", async () => {
    const { computer, stop } = plain()
    const { verdict, steps } = await check(computer, () => Promise.reject(new Error("must not run")), { assertion: { requires: ["screenshot", "command"] } })
    stop()
    expect(verdict.result).toBe("unproven")
    expect(verdict.observed).toContain("command")
    expect(steps).toEqual([])
  })
})

describe.skipIf(!browserReady)("the tester's tools", () => {
  test("there is no tool for files, commands or source", async () => {
    const { computer, stop } = plain()
    let answer = ""
    await check(computer, async (use) => {
      answer = (await use("run_command", { command: "ls" })).text
    })
    stop()
    expect(answer).toBe("There is no such tool. There are: go, look, click, type, select, press, wait_for, screenshot, new_browser, come_back, restart_product, report_problem, record_verdict.")
  })

  test("only paths of the product open", async () => {
    const { computer, stop } = plain()
    const answers: { ok: boolean; text: string }[] = []
    await check(computer, async (use) => {
      for (const path of ["//example.com/", "/\\example.com", "http://example.com", "file:///etc/hosts", "javascript:alert(1)"]) answers.push(await use("go", { path }))
      answers.push(await use("press", { ref: "e1", key: "Enter", extra: 1 }))
    })
    stop()
    expect(answers.map((answer) => answer.ok)).toEqual([false, false, false, false, false, false])
    expect(answers[0]!.text).toContain("stay inside the product")
    expect(answers[5]!.text).toContain('"extra" is not known')
  })

  test("dialogs, new tabs, page errors, stale refs and waiting are explained", async () => {
    const { computer, stop } = hostedProduct((request) =>
      new URL(request.url).pathname === "/second"
        ? html("<h1>Second</h1>")
        : new URL(request.url).pathname === "/broken"
          ? new Response("no", { status: 500 })
          : html(`<button onclick="document.title = String(confirm('Sure?')); fetch('/broken'); setTimeout(() => { throw new Error('Oops') })">Ask</button>
                  <a href="/second" target="_blank">Open</a><button onclick="setTimeout(() => this.replaceWith('Late text'), 1200)">Later</button>`))
    const said: Record<string, string> = {}
    await check(computer, async (use) => {
      const page = (await use("go", { path: "/" })).text
      said["ask"] = (await use("click", { ref: refOf(page, 'button "Ask"') })).text
      await use("click", { ref: refOf(page, 'button "Later"') })
      said["late"] = (await use("wait_for", { text: "Late text", seconds: 5 })).text
      said["stale"] = (await use("click", { ref: refOf(page, 'button "Later"') })).text
      said["tab"] = (await use("click", { ref: refOf(page, 'link "Open"') })).text
    })
    stop()
    for (const part of ['A dialog asked: "Sure?". It was accepted.', "Title: true", "answered 500 to GET /broken", "The page reported an error: Oops"]) expect(said["ask"]).toContain(part)
    expect(said["late"]).toContain('"Late text" is there.')
    expect(said["stale"]).toContain("There is no element")
    expect(said["tab"]).toContain("A new tab opened")
    expect(said["tab"]).toContain('heading "Second"')
  })
})

describe.skipIf(!browserReady)("a page", () => {
  test("reaches the product over sockets, at the address the product knows itself by", async () => {
    const live = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request, server) => (server.upgrade(request) ? undefined : html(`<p id="out"></p><script>new WebSocket("ws://" + location.host + "/live").onmessage = (event) => (out.textContent = event.data)</script>`)),
      websocket: { open: (socket) => void socket.send("Hello from the socket"), message() {} },
    })
    const { computer, stop } = plain({ open: async () => ({ url: "", host: "127.0.0.1", port: live.port! }) })
    let seen = ""
    await check(computer, async (use) => {
      await use("go", { path: "/" })
      seen = (await use("wait_for", { text: "Hello from the socket", seconds: 5 })).text
    })
    stop()
    live.stop(true)
    expect(seen).toContain("Address: http://localhost:3000/")
    expect(seen).toContain("paragraph [ref=e2]: Hello from the socket")
  })

  test("cannot reach anything but the product", async () => {
    // Everything here belongs to this test and counts who gets through.
    const reached: string[] = []
    const tcp = createServer((socket) => {
      reached.push("tcp")
      socket.destroy()
    })
    await new Promise<void>((resolve) => tcp.listen(0, "127.0.0.1", resolve))
    const udp = createSocket("udp4", () => void reached.push("udp"))
    await new Promise<void>((resolve) => udp.bind(0, "127.0.0.1", resolve))
    const port = (tcp.address() as { port: number }).port
    const packets = udp.address().port

    const { computer, stop } = hostedProduct((request) => {
      const { pathname } = new URL(request.url)
      if (pathname === "/away") return Response.redirect(`http://127.0.0.1:${port}/redirected`)
      if (pathname === "/worker.js") return new Response(`fetch("http://127.0.0.1:${port}/worker", { mode: "no-cors" })`, { headers: { "content-type": "text/javascript" } })
      return html(`
        <link rel="dns-prefetch" href="//prefetch.example.com"><link rel="preconnect" href="http://127.0.0.1:${port}">
        <img src="http://127.0.0.1:${port}/image"><img src="/away"><iframe src="http://localhost:${port}/frame"></iframe><iframe src="file:///etc/hosts"></iframe>
        <a href="http://127.0.0.1:${port}/link">Leave</a><p id="done"></p>
        <script>
          const out = "http://127.0.0.1:${port}/"
          const tries = [
            fetch(out + "fetch", { mode: "no-cors" }), fetch("https://example.com/", { mode: "no-cors" }), fetch("/away", { mode: "no-cors" }),
            new Promise((resolve) => (new WebSocket("ws://127.0.0.1:${port}/socket").onclose = resolve)),
            Promise.resolve(navigator.sendBeacon(out + "beacon", "x")),
            Promise.resolve(new Worker("/worker.js")),
            (async () => {
              const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:${packets}" }] })
              peer.createDataChannel("x")
              await peer.setLocalDescription(await peer.createOffer())
            })(),
            (async () => new WebTransport("https://127.0.0.1:${packets}/").ready)(),
          ]
          Promise.allSettled(tries).then(() => setTimeout(() => (done.textContent = "All tried"), 1500))
        </script>`)
    })
    let left = ""
    const { file, validation } = await check(computer, async (use) => {
      await use("go", { path: "/" })
      const page = (await use("wait_for", { text: "All tried", seconds: 15 })).text
      expect(page).toContain("All tried")
      left = (await use("click", { ref: refOf(page, 'link "Leave"') })).text
    })
    stop()
    tcp.close()
    udp.close()
    expect(reached).toEqual([])
    expect(left).toContain("outside the product")
    const refused = (JSON.parse(file("network")) as { type: string; url: string }[]).filter((entry) => entry.type === "refused").map((entry) => entry.url)
    for (const part of ["/image", "/frame", "/fetch", "/redirected", "/beacon", "/worker", "/link", "example.com:443", `127.0.0.1:${port}`]) expect(refused.some((url) => url.includes(part))).toBe(true)
    expect(validation.verdicts[0]!.result).toBe("unproven")
  })
})
