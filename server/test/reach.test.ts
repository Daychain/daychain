// What the service does around the connectors by itself: old containers go once, a program is fetched once, a factory grows only while nothing
// works, and a fault is said once. Containers and models are stand-ins, so nothing here needs Docker.

import { afterEach, expect, test } from "bun:test"
import { join } from "node:path"
import type { ConnectorContainers } from "../../extend/contract"
import { State } from "../../factory/src/state"
import type { Vault } from "../../vault/contract"
import { openReach, type ReachOptions } from "../src/projects/reach"
import { harness, running, until } from "./service.harness"

const open: (() => Promise<unknown> | void)[] = []
afterEach(async () => { for (const close of open.splice(0).reverse()) await close() })

type Line = { level: string; about: string; says: string }
/** A real factory whose service has ended, so that only this one gives the vault its rules. */
async function begun(more: Partial<ReachOptions> = {}) {
  const it = harness(), id = await running(it), where = it.service.projects.where(id)!, vault = it.service.vault()!
  await it.service.extend.close()
  open.push(() => it.service.stop())
  const said: Line[] = [], log = { add: (level: string, about: string, says: string) => { said.push({ level, about, says }) } } as never
  const reach = openReach({ home: join(it.home, "second"), vault: () => vault, beside: () => [], log, ...more })
  open.push(() => reach.close())
  return { it, id, where, reach, said, factory: new State(where).meet() }
}
const PROGRAM = (letter: string) => ({ url: "https://api.example.com", "x-daychain": { image: { name: `ghcr.io/example/server@sha256:${letter.repeat(64)}`, command: ["new"], base: { env: "SERVICE_URL", url: "https://api.example.com" } }, tools: { find: "read" as const } } })

test("what a crash left behind goes once before the first program runs, and each program is fetched once", async () => {
  const did: string[] = [], container: ConnectorContainers = async recipe => {
    did.push(`runs ${recipe.image.at(-1)}`)
    let child: Bun.Subprocess<"pipe", "pipe", "ignore"> | null = null
    return { said: () => "", async end() { child?.kill(9) }, async line(command) {
      const started = child = Bun.spawn(["bun", join(import.meta.dir, "../../extend/test/connect/program.ts"), ...command], { stdin: "pipe", stdout: "pipe", stderr: "ignore" })
      return { input: new WritableStream<Uint8Array>({ write(part) { started.stdin.write(part); started.stdin.flush() }, close() { started.stdin.end() } }), output: started.stdout }
    } }
  }
  let away = true
  const { reach, where, factory } = await begun({ containers: {
    sealedContainers: ({ keeper, owner }) => { did.push(`for ${owner === undefined ? "nobody" : "its factory"}${keeper ? ", with a keeper" : ""}`); return container },
    async sweep(owner) { did.push(`sweeps ${owner}`); return 0 },
    async fetchImage(image) { did.push(`fetches ${image.at(-1)}`); if (away) throw new Error("The registry does not answer.") },
  } })
  const whole = (await reach.of(where))!, look = async (letter: string) => whole.try({ name: "plants", entry: PROGRAM(letter) }, "person:owner")
  // Opening a factory starts nothing and fetches nothing.
  expect(did).toEqual([])
  expect(JSON.stringify(await look("a"))).toContain("The registry does not answer.")
  expect(did).toEqual([`sweeps ${factory}`, "fetches a"])
  // What failed is tried anew. What is here is not fetched again, and nothing is swept while programs may run.
  away = false
  expect((await look("a")).ok).toBe(true)
  expect((await look("a")).ok).toBe(true)
  expect((await look("b")).ok).toBe(true)
  const once = ["for its factory, with a keeper"]
  expect(did.slice(2)).toEqual(["fetches a", ...once, "runs a", ...once, "runs a", "fetches b", ...once, "runs b"])
}, 60_000)

test("a factory grows only while none of its engines does a step, and tidies once a day", async () => {
  let idle = false
  const { reach, where } = await begun({ idle: () => idle, growEveryMs: 20 }), whole = (await reach.of(where))!, did: string[] = []
  whole.grow.work = async wish => { did.push(`work ${wish}`); return null }
  whole.grow.tidy = async () => { did.push("tidy"); return { out: [], proposed: [] } }
  await Bun.sleep(120)
  expect(did).toEqual([])
  idle = true
  await until(() => did.length > 3, "Its time for itself")
  expect(did.filter(one => one === "tidy")).toHaveLength(1)
  expect(did[0]).toBe("tidy")
  await reach.close()
  const then = did.length
  await Bun.sleep(80)
  expect(did).toHaveLength(then)
}, 60_000)

test("what went in by itself is told, and a fault while growing stops no other time", async () => {
  const told: string[] = []
  let turn = 0
  const { reach, where, said } = await begun({ idle: () => true, growEveryMs: 60, grew: (_tree, { title }) => told.push(title) }), whole = (await reach.of(where))!
  whole.grow.tidy = async () => ({ out: [], proposed: [] })
  whole.grow.work = async () => { turn++; if (turn === 1) throw new Error("The model gave no answer."); return turn === 2 ? { title: "A quick test runner", goesIn: { kind: "by_itself" } } as never : null }
  await until(() => turn > 3, "A few turns")
  expect(told).toEqual(["A quick test runner"])
  expect(said.map(({ says }) => says)).toEqual(expect.arrayContaining(["This factory could not make anything for itself now: The model gave no answer.", "A quick test runner went in by itself. An owner can still take it out."]))
}, 60_000)

test("a vault that cannot be opened is said once, and again when it was fine in between", async () => {
  const { it, where } = await begun(), said: string[] = [], good = it.service.vault()!
  let now: () => Vault = () => { throw new Error("Its key is gone.") }
  const reach = openReach({ home: join(it.home, "third"), vault: () => now(), beside: () => [], log: { add: (_level: string, _about: string, says: string) => { said.push(says) } } as never })
  open.push(() => reach.close())
  for (const _ of [1, 2, 3]) expect((await reach.follow(where)).factory.id).not.toBeNull()
  expect(said).toEqual(["The keys and connectors of this factory could not be opened: Its key is gone."])
  now = () => good
  await reach.follow(where)
  await reach.only(new Set())
  now = () => { throw new Error("Its key is gone.") }
  await reach.follow(where)
  expect(said).toHaveLength(2)
}, 60_000)
