// Two engines on one machine, as they are when each factory has a user of its own: nothing is shared but the container engine.
import { randomBytes } from "node:crypto"
import { afterAll, describe, expect, test } from "bun:test"
import { docker } from "../../src/computer/docker.ts"
import { memoryLimiter } from "../../src/computer/limiter.ts"
import { overdueMs, sharedMemory } from "../../src/computer/shared.ts"
import { lease, leaseLabel, ready } from "./support.ts"

const pool = `test-${randomBytes(4).toString("hex")}`
const engine = () => sharedMemory({ total: async () => 1000, pool, pauseMs: () => 20 + Math.random() * 60 })
const name = () => `daychain-${randomBytes(6).toString("hex")}`
const make = (id: string, deadline = Date.now() + 60_000) => (labels: string[]) => docker(["volume", "create", "--label", `${leaseLabel}=${lease}`, "--label", `dev.daychain.deadline=${deadline}`, ...labels, id])
const drop = (id: string) => docker(["volume", "rm", "--force", id])
const waits = async () => (await docker(["volume", "ls", "--filter", `label=dev.daychain.waits=${pool}`, "--format", "{{.Name}}"])).split("\n").filter(Boolean)
const mine = async () => (await docker(["volume", "ls", "--filter", `label=${leaseLabel}=${lease}`, "--format", "{{.Name}}"])).split("\n").filter(Boolean)

describe.skipIf(!ready)("the memory of one machine", () => {
  afterAll(async () => { for (const id of [...await mine(), ...await waits()]) await drop(id) })

  test("two engines together never take more than the machine gives, and whoever waits gets its turn", async () => {
    const one = engine(), two = engine(), order: string[] = [], [a, b, c] = [name(), name(), name()] as const
    await one.claim(a, 600, make(a))
    expect(await two.free()).toBe(400)
    const waiting = two.claim(b, 600, make(b)).then(() => order.push("b"))
    await one.claim(c, 300, make(c))
    await Bun.sleep(400)
    expect(order).toEqual([])
    await drop(a)
    await waiting
    expect(order).toEqual(["b"])
    expect(await one.free()).toBe(100)
    for (const id of [b, c]) await drop(id)
  }, 60_000)

  test("two pools together keep to what the machine gives, and one that waits for its own pool holds up no other", async () => {
    const other = `${pool}-b`, a = name(), b = name(), c = name(), order: string[] = []
    // Others may use this machine at the same time and come and go, so the ceiling always lies as far above what they have. One that is long overdue does not count.
    const there = async () => (await docker(["volume", "ls", "--filter", "label=dev.daychain.memory", "--format", ["memory", "pool", "deadline"].map(label => `{{.Label "dev.daychain.${label}"}}`).join("\t")])).split("\n").map(line => line.split("\t")).filter(([mb, of, deadline]) => mb && of !== pool && of !== other && Date.now() <= Number(deadline) + overdueMs).reduce((sum, [mb]) => sum + Number(mb), 0)
    const both = (of: string) => sharedMemory({ total: async () => 1000, pool: of, machine: async () => (await there()) + 1000, pauseMs: () => 40 }), one = both(pool), two = both(other)
    await one.claim(a, 700, make(a))
    expect(await two.free()).toBe(300)
    const waiting = two.claim(b, 700, make(b)).then(() => order.push("b"))
    await Bun.sleep(400)
    expect(order).toEqual([])
    await drop(a)
    await waiting
    // The second pool is full for this one. That is no reason for the first pool to wait.
    const stop = new AbortController(), full = two.claim(c, 400, make(c), stop.signal).catch(() => {})
    await Bun.sleep(400)
    await one.claim(a, 300, make(a))
    stop.abort()
    await full
    for (const id of [a, b]) await drop(id)
  }, 90_000)

  test("of many that come at once only as many get in as fit, whatever the order", async () => {
    let held = 0, most = 0
    await Promise.all(Array.from({ length: 5 }, async () => {
      const id = name()
      await engine().claim(id, 400, make(id))
      most = Math.max(most, held += 400)
      await Bun.sleep(150)
      held -= 400
      await drop(id)
    }))
    expect(most).toBeLessThanOrEqual(1000)
    expect(await mine()).toEqual([])
  }, 90_000)

  test("whoever waits longest goes first, also before an engine that comes back at once", async () => {
    const [busy, patient, ...more] = Array.from({ length: 5 }, name) as [string, string, ...string[]], order: string[] = []
    await engine().claim(busy, 1000, make(busy))
    const waiting = engine().claim(patient, 1000, make(patient)).then(async () => { order.push("patient"); await Bun.sleep(100); await drop(patient) })
    await Bun.sleep(1500)
    const eager = more.map(async (id) => { await engine().claim(id, 500, make(id)); order.push("eager"); await drop(id) })
    await Bun.sleep(1500)
    await drop(busy)
    await Promise.all([waiting, ...eager])
    expect(order).toEqual(["patient", "eager", "eager", "eager"])
    expect(await waits()).toEqual([])
  }, 90_000)

  test("an engine that ended while it waited is not waited for", async () => {
    const id = name(), left = `${name()}-waits-0`
    await docker(["volume", "create", "--label", `${leaseLabel}=${lease}`, "--label", `dev.daychain.waits=${pool}`, "--label", "dev.daychain.since=1", "--label", `dev.daychain.deadline=${Date.now() + 2000}`, left])
    const began = Date.now()
    await engine().claim(id, 1000, make(id))
    expect(Date.now() - began).toBeGreaterThan(1000)
    await drop(id)
    expect(await waits()).toEqual([])
  }, 60_000)

  test("one that stops waiting leaves nothing behind, and one left behind stops counting after its time", async () => {
    const gone = name(), next = name(), stop = new AbortController()
    await engine().claim(gone, 900, make(gone))
    const waiting = engine().claim(next, 900, make(next), stop.signal)
    setTimeout(() => stop.abort(), 200)
    expect(waiting).rejects.toThrow("Nobody waits")
    await waiting.catch(() => {})
    expect(await mine()).toEqual([gone])
    expect(await waits()).toEqual([])
    await drop(gone)
    await engine().claim(gone, 900, make(gone, Date.now() - 6 * 60_000))
    expect(await engine().free()).toBe(1000)
  }, 60_000)
})

test("a wait inside one engine ends too, and lets the next one through", async () => {
  const limiter = memoryLimiter(1000), first = await limiter.acquire(800), stop = new AbortController()
  const big = limiter.acquire(900, stop.signal), small = limiter.acquire(100)
  stop.abort()
  expect(big).rejects.toThrow("Nobody waits")
  const release = await small
  release(); first()
  await limiter.acquire(1000)
  expect(limiter.acquire(1, AbortSignal.abort())).rejects.toThrow("Nobody waits")
})
