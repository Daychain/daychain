// The program of a connector in real containers. Only with DAYCHAIN_TEST_CONTAINERS=1,
// on a machine with Docker and the two images named below. It uses no package of
// others, because this test itself runs outside a container.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Duplex } from "node:stream"
import { docker } from "../../../engine/src/computer/docker"
import { serveOutgoing } from "../../../engine/src/computer/egress"
import { sealedContainers, sweep } from "../../src/connect/sealed"
import type { Message } from "./servers"

const KEEPER = "node:26.15.0-bookworm-slim", BUN = "oven/bun:1.4.5", OWNER = `test-${process.pid}`, SECRET = "made-up-value-7431"
let image = ""

const recipe = (more: object = {}) => ({ image, workdir: "/", setup: [], services: [], checks: {}, env: {}, secrets: [], allowHosts: [], limits: { memoryMb: 256, cpus: 1, pids: 64, minutes: 5 }, ...more }) as never
const start = sealedContainers({ keeper: KEEPER, owner: OWNER })
type Container = Awaited<ReturnType<typeof start>>
/** Asks a program one thing after the other, by hand. */
async function speak(container: Container, how: string) {
  const { input, output } = await container.line([how]), writer = input.getWriter(), reader = output.getReader(), decoder = new TextDecoder()
  let rest = "", id = 0
  return { async ask(method: string, params: object = {}): Promise<Message | null> {
    await writer.write(new TextEncoder().encode(`${JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })}\n`))
    for (;;) { const end = rest.indexOf("\n"); if (end >= 0) { const line = rest.slice(0, end); rest = rest.slice(end + 1); return JSON.parse(line) as Message } const { value, done } = await reader.read(); if (done) return null; rest += decoder.decode(value) }
  }, reader }
}
const textOf = (message: Message | null): any => JSON.parse((message!.result as { content: { text: string }[] }).content[0]!.text)
const running = async () => (await docker(["ps", "-aq", "--filter", `label=daychain.connector=${OWNER}`])).split("\n").filter(Boolean).length

describe.skipIf(process.env["DAYCHAIN_TEST_CONTAINERS"] !== "1")("a program of others", () => {
  beforeAll(async () => {
    const folder = mkdtempSync(join(tmpdir(), "daychain-image-"))
    try {
      const built = await Bun.build({ entrypoints: [`${import.meta.dir}/program.ts`], target: "bun", outdir: folder })
      if (!built.success) throw new Error("the stand-in could not be built")
      writeFileSync(join(folder, "Dockerfile"), `FROM ${BUN}\nCOPY program.js /program.js\nENTRYPOINT ["bun", "/program.js"]\n`)
      image = (await docker(["build", "--quiet", "--network", "none", "--label", `daychain.connector.image=${OWNER}`, folder], 120_000)).trim()
    } finally { rmSync(folder, { recursive: true, force: true }) }
  }, 150_000)
  afterAll(async () => { await sweep(OWNER); if (image) await docker(["image", "rm", "-f", image]).catch(() => {}) }, 60_000)

  test("it answers, reaches nothing but what it may, writes nothing and knows no key", async () => {
    const asked: string[] = []
    const container = await start(recipe({ env: { SERVICE_URL: "https://registry.npmjs.org" } }), "stand-in", { secrets: {}, serve: async client => { asked.push("one"); await serveOutgoing(client, new Set(["registry.npmjs.org"])) } })
    try {
      const program = await speak(container, "looks")
      expect((await program.ask("initialize"))!.result).toMatchObject({ serverInfo: { name: "stand-in" } })
      const found = textOf(await program.ask("tools/call", { name: "find", arguments: {} }))
      expect(found).toMatchObject({ who: 65534, tmp: "yes: wrote", docker: false, lines: "lo", secrets: [] })
      for (const what of ["root", "outside", "metadata", "names"]) expect(found[what]).toStartWith("no: ")
      // Another host is refused at the way out, and the one it needs answers.
      expect(found.other).not.toContain("Example Domain")
      expect(found.allowed).toStartWith("yes: ")
      expect(asked.length).toBeGreaterThanOrEqual(2)
    } finally { await container.end() }
    expect(await running()).toBe(0)
  }, 60_000)

  test("with a key at the door, the program asks without encryption and the door sees it", async () => {
    const seen: string[] = []
    // A stand-in for door.serve() of the vault: it reads the request, and would add the key and send it on encrypted.
    const serve = async (client: Duplex): Promise<void> => { client.once("data", (part: Buffer) => { seen.push(part.toString("latin1")); client.end("HTTP/1.1 200 OK\r\nContent-Length: 13\r\nConnection: close\r\n\r\nfrom the door") }) }
    const container = await start(recipe({ env: { SERVICE_URL: "http://api.example.com" } }), "stand-in", { secrets: {}, serve })
    try {
      const program = await speak(container, "looks"), found = textOf(await program.ask("tools/call", { name: "find", arguments: {} }))
      expect(found.allowed).toBe("yes: 200 from the door")
      expect(seen.some(text => text.startsWith("GET http://api.example.com/hello HTTP/1.1\r\n"))).toBe(true)
    } finally { await container.end() }
  }, 60_000)

  test("a key that is handed over is in no command line", async () => {
    const container = await start(recipe({ secrets: ["PLACE"] }), "stand-in", { secrets: { PLACE: SECRET }, serve: async client => void client.destroy() })
    try {
      const program = await speak(container, "looks")
      await program.ask("initialize")
      const lines = readdirSync("/proc").filter(name => /^\d+$/.test(name)).flatMap(name => { try { return [readFileSync(`/proc/${name}/cmdline`, "utf8")] } catch { return [] } })
      expect(lines.some(line => line.includes("PLACE"))).toBe(true)
      expect(lines.some(line => line.includes(SECRET))).toBe(false)
      expect(textOf(await program.ask("tools/call", { name: "find", arguments: {} })).secrets).toEqual(["PLACE"])
    } finally { await container.end() }
    for (const name of ["DOCKER_HOST", "PATH", "LD_PRELOAD"]) {
      const other = await start(recipe(), "stand-in", { secrets: { [name]: "x" }, serve: async () => {} })
      await expect(other.line([])).rejects.toThrow(`may not be called ${name}`)
      await other.end()
    }
  }, 60_000)

  test("its last words are kept, and one that floods can be ended", async () => {
    const container = await start(recipe(), "stand-in", { secrets: {}, serve: async () => {} })
    expect(await (await speak(container, "speaks-last")).ask("initialize").catch(() => null)).toBeNull()
    for (let tries = 0; !container.said() && tries < 50; tries++) await Bun.sleep(100)
    expect(container.said()).toContain("I need a setting called PLACE.")
    const { reader } = await speak(container, "floods")
    expect((await reader.read()).value!.length).toBeGreaterThan(0)
    await container.end()
    expect(await running()).toBe(0)
    await expect(container.line([])).rejects.toThrow("has ended")
  }, 60_000)

  test("an image without a digest is not taken, and what was left behind is swept away", async () => {
    await expect(start(recipe({ image: "oven/bun:1.4.5" }), "stand-in", { secrets: {}, serve: async () => {} })).rejects.toThrow("not named by its digest")
    const left = await start(recipe(), "stand-in", { secrets: {}, serve: async () => {} })
    await left.line(["silent"])
    for (let tries = 0; await running() < 2 && tries < 50; tries++) await Bun.sleep(100)
    expect(await sweep(`${OWNER}-other`)).toBe(0)
    expect(await sweep(OWNER)).toBe(2)
    await left.end()
  }, 60_000)
})
