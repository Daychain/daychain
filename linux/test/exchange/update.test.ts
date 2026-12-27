import { expect, setDefaultTimeout, test } from "bun:test"
import { appendFileSync, copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { lookAt } from "../../src/bridge/door"
import { publicHalf, seal } from "../../src/program/release"
import { generateKeyPairSync } from "node:crypto"
import { each, EVERY, pairs } from "./many"
import { World } from "./world"

setDefaultTimeout(EVERY ? 900_000 : 90_000)

async function busy(world: World): Promise<void> {
  await world.start()
  await world.until(state => state !== null)
  await world.works(10)
}
/** Program and data of one version, everything that was finished still there, nothing left over, and at work again. */
async function sound(world: World, version: 1 | 2): Promise<void> {
  const state = await world.until(state => state?.version === `${version}.0.0` && state.holds.length === 0)
  expect(state?.ready).toBe(true)
  expect(world.versions()).toEqual({ program: version, engine: version, second: version })
  expect(world.left()).toEqual([])
  expect(world.wayBack()).toEqual(version === 2 ? { id: expect.any(String), from: "1.0.0", copy: true, program: true } : null)
  await world.works()
  // First what was said, then what is there: the service goes on meanwhile.
  const done = world.done(), { steps } = world.data("engines/acme/engine.db"), second = world.data("second.db").steps
  expect(done.filter(n => !steps.has(n) || !second.has(n))).toEqual([])
  // No program ever opened data of a newer one, and the new one never worked before it was accepted and lost that again.
  expect(world.lines().filter(line => line.startsWith("MIX"))).toEqual([])
  expect(new Set(done).size).toBe(done.length)
}

const FORWARD = ["journal", "on hold", "steps finished", "stopped", "saved", "journal: between", "new program", "started", "came up", "journal: after"], FINISH = ["command renewed", "way back kept", "released", "service as before", "journal gone", "tidied"]
const GO_BACK = ["undo: stopped", "undo: no program", "undo: data back", "undo: old one back"], CLOSE = ["released", "service as before", "journal gone", "tidied"]
const isBetween = (step: string) => FORWARD.indexOf(step) >= FORWARD.indexOf("journal: between") && FORWARD.indexOf(step) < FORWARD.indexOf("journal: after")
const isAfter = (step: string) => FORWARD.indexOf(step) < 0 || step === "journal: after"

test("an update keeps everything, and the command follows it", async () => {
  await each([null], async (_, world) => {
    await busy(world)
    const { code, data, steps } = await world.command({ do: "update", args: [world.release("2.0.0")] })
    expect({ code, data }).toEqual({ code: 0, data: { result: "updated", from: "1.0.0", to: "2.0.0", why: "", shown: null } })
    // The kills below are only worth something when these are all the steps there are.
    expect(steps).toEqual([...FORWARD, ...FINISH])
    await sound(world, 2)
    expect(readFileSync(world.where.command, "utf8")).toContain("2.0.0")
  })
})

test("killed after every step, and what mends it killed twice more, it is all old or all new", async () => {
  const cases = pairs([...FORWARD, ...FINISH], first => (first === "journal gone" || first === "tidied" ? ["tidied"] : isAfter(first) ? FINISH : isBetween(first) ? [...GO_BACK, ...CLOSE] : CLOSE))
  await each(cases, async ({ first, second }, world, index) => {
    await busy(world)
    expect((await world.command({ do: "update", args: [world.release("2.0.0")], die: first })).killed).toBe(true)
    // Every other time the power goes, and the service starts before anything is mended.
    if (index % 2) { await world.reboot(); await Bun.sleep(150) }
    const mended = await world.command({ do: "settle", die: second })
    if (index % 3 === 0) await world.reboot()
    await world.command({ do: "settle", die: second })
    expect(mended.killed || first === "journal gone" || first === "tidied").toBe(true)
    await world.command({ do: "settle" })
    await sound(world, isAfter(first) ? 2 : 1)
  })
})

test("the power goes while it is taken back: nothing starts on data that is not its own", async () => {
  await each(GO_BACK, async (die, world) => {
    await busy(world)
    expect((await world.command({ do: "update", args: [world.release("2.0.0")], die: "came up" })).killed).toBe(true)
    expect((await world.command({ do: "settle", die })).killed).toBe(true)
    await world.reboot()
    await Bun.sleep(250)
    await world.command({ do: "settle" })
    await sound(world, 1)
  })
})

test("the disk is full at any step: it goes back by itself, or it is finished the next time", async () => {
  await each([...FORWARD, ...FINISH], async (full, world) => {
    await busy(world)
    const { code, data, said } = await world.command({ do: "update", args: [world.release("2.0.0")], full })
    if (!isAfter(full)) {
      expect(code).toBe(isBetween(full) ? 6 : 1)
      expect(data["why"]).toBe("The disk is full.")
      expect(said).toContain("The disk is full.")
      await sound(world, 1)
      return
    }
    if (code !== 0) { expect(code).toBe(7); await world.command({ do: "settle" }) }
    await sound(world, 2)
  })
})

test("a new version that is no good is taken back, with the old data", async () => {
  const bad = [["breaks", { breaks: true }, "it stops again and again"], ["silent", { silent: true }, "it did not answer"], ["deaf", { deaf: true }, "does not keep the hold"], ["falls", { falls: 120 }, "it stops again and again"]] as const
  await each([...bad], async ([, behaviour, why], world) => {
    world.behaviour = { "2.0.0": behaviour }
    await busy(world)
    const { code, data } = await world.command({ do: "update", args: [world.release("2.0.0")], limits: { answerMs: 2_500, steadyMs: 400 } })
    expect({ code, result: data["result"] }).toEqual({ code: 6, result: "went-back" })
    expect(data["why"]).toContain(why)
    if ("deaf" in behaviour) {
      // It worked although it was not allowed to, and that work is gone with it. Nothing older is.
      await world.until(state => state?.version === "1.0.0")
      expect(world.versions()).toEqual({ program: 1, engine: 1, second: 1 })
      expect(world.left()).toEqual([])
    } else await sound(world, 1)
    expect(readFileSync(world.where.command, "utf8")).toContain("1.0.0")
  })
})

test("a factory that does not go on hold is left alone", async () => {
  await each([null], async (_, world) => {
    world.behaviour = { "1.0.0": { deaf: true } }
    await busy(world)
    const { code, data } = await world.command({ do: "update", args: [world.release("2.0.0")], limits: { answerMs: 500 } })
    expect({ code, result: data["result"] }).toEqual({ code: 1, result: "not-started" })
    expect(data["why"]).toContain("did not go on hold")
    // Not even started again.
    expect(world.lines().filter(line => line.startsWith("start"))).toEqual(["start 1"])
    expect(world.versions().program).toBe(1)
  })
})

test("files that are not a release for this server change nothing", async () => {
  await each([null], async (_, world) => {
    await busy(world)
    const { root } = world, good = world.release("2.0.0"), other = generateKeyPairSync("ed25519").privateKey, make = (name: string) => { const file = join(root, name); copyFileSync(good, file); return file }
    const unsigned = join(root, "unsigned"), foreign = make("foreign"), changed = make("changed"), longer = make("longer")
    writeFileSync(unsigned, "#!/bin/sh\necho hello\n")
    seal(foreign, { version: "2.0.0", system: `${process.platform}-${process.arch}` }, other)
    writeFileSync(changed, readFileSync(changed, "latin1").replace("exec", "eXec"), "latin1")
    appendFileSync(longer, "more")
    const refused: [string, string][] = [
      [join(root, "none"), "There is no file"], [root, "There is no file"], [unsigned, "not a signed release"], [foreign, "not signed by Daychain"], [changed, "damaged"], [longer, "not a signed release"],
      [world.release("3.0.0", join(root, "elsewhere"), "linux-riscv"), "linux-riscv"], [world.release("0.9.0"), "older than 1.0.0"],
    ]
    for (const [file, why] of refused) {
      const { code, data, steps } = await world.command({ do: "update", args: [file] })
      expect({ file, code, result: data["result"], steps }).toEqual({ file, code: 1, result: "not-started", steps: [] })
      expect(data["why"]).toContain(why)
    }
    const without = await world.command({ do: "update", args: [good], key: null })
    expect({ code: without.code, result: without.data["result"] }).toEqual({ code: 1, result: "not-started" })
    expect(without.data["why"]).toContain("without the public key")
    const low = await world.command({ do: "update", args: [good], free: 1_000_000 })
    expect(low.data["why"]).toContain("not enough disk space")
    expect((await world.command({ do: "update", args: [world.release("1.0.0")] })).data["result"]).toBe("nothing-to-do")
    expect(world.lines().filter(line => line.startsWith("start"))).toEqual(["start 1"])
    await sound(world, 1)
    expect(publicHalf(other)).toHaveLength(43)
  })
})

test("a running step may finish, and the person may stop waiting for it", async () => {
  await each(["waits", "stopped", "too long", "line lost"], async (kind, world) => {
    world.behaviour = { "1.0.0": { stepMs: 700 } }
    await world.start()
    await world.until(state => state?.working === 1)
    await Bun.sleep(100)
    const update = world.begin({ do: "update", args: [world.release("2.0.0")], ...(kind === "too long" ? { limits: { drainMs: 100 } } : {}) })
    if (kind !== "too long") {
      await world.until(state => state?.holds.includes("update") ?? false)
      // Until the service is stopped, the app still reaches the factory and shows what it does.
      expect(await lookAt("acme", world.root)).not.toBe("updating")
    }
    if (kind === "stopped" || kind === "line lost") {
      update.kill(kind === "stopped" ? "SIGINT" : "SIGHUP")
    }
    const out = await new Response(update.stdout).text(), { code, data, said } = JSON.parse(out)
    if (kind === "waits" || kind === "line lost") {
      expect({ code, result: data.result }).toEqual({ code: 0, result: "updated" })
      expect(said).toContain("Waiting for one running step")
      await sound(world, 2)
    } else {
      expect({ code, result: data.result }).toEqual({ code: 1, result: "not-started" })
      expect(data.why).toContain(kind === "stopped" ? "Stopped by you" : "took longer")
      world.behaviour = {}
      await sound(world, 1)
    }
  })
})

test("a factory that was only just started is waited for, and its running step finishes", async () => {
  await each([null], async (_, world) => {
    world.behaviour = { "1.0.0": { late: 900, stepMs: 1_500 } }
    await world.start()
    await Bun.sleep(400)
    const { code, said } = await world.command({ do: "update", args: [world.release("2.0.0")] })
    expect([code, said.includes("Waiting for one running step"), said.includes("does not answer")]).toEqual([0, true, false])
    // The step that ran is on record: it was not cut off.
    expect(world.lines()).toContain("done 1 by 1")
    await sound(world, 2)
  })
})

test("Ctrl+C when nothing can be stopped any more: it says so, and finishes", async () => {
  await each([null], async (_, world) => {
    await busy(world)
    const update = world.begin({ do: "update", args: [world.release("2.0.0")], limits: { steadyMs: 1_500, watchMs: 60_000 } })
    await world.until(state => state?.version === "2.0.0")
    update.kill("SIGINT")
    const { code, data, said } = JSON.parse(await new Response(update.stdout).text())
    expect({ code, result: data.result }).toEqual({ code: 0, result: "updated" })
    expect(said).toContain("This has to be finished now, or the factory would be left halfway.")
    await sound(world, 2)
  })
})

test("a command that dies: the server finishes or undoes it, and nobody has to type anything", async () => {
  await each(["on hold", "saved", "started", "journal: after", "released"], async (die, world) => {
    world.guards = true
    await busy(world)
    expect((await world.command({ do: "update", args: [world.release("2.0.0")], die })).killed).toBe(true)
    const version = isAfter(die) ? 2 : 1
    await world.until(state => state?.version === `${version}.0.0` && state.holds.length === 0 && !world.left().length, 20_000)
    await sound(world, version)
  })
})

test("the same for a way back and for a restore that die", async () => {
  await each([["back", "signed out"], ["back", "journal: after"], ["restore", "switched"], ["restore", "journal: after"]] as const, async ([what, die], world) => {
    await busy(world)
    const backup = String((await world.command({ do: "backup" })).data["folder"])
    if (what === "back") expect((await world.command({ do: "update", args: [world.release("2.0.0")] })).code).toBe(0)
    const from = what === "back" ? "2.0.0" : "1.0.0"
    world.guards = true
    expect((await world.command({ do: what, args: what === "back" ? [] : [backup], yes: true, die })).killed).toBe(true)
    const done = die === "journal: after"
    await world.until(state => state?.version === (done ? "1.0.0" : from) && state.holds.join() === (done ? "restored" : "") && !world.left().length, 20_000)
    expect(world.live().endsWith(what === "restore" && done ? "data-2" : "data-1")).toBe(true)
  })
})

test("a note that is damaged stops everything with a sentence, and without it the factory gets to work again", async () => {
  await each([null], async (_, world) => {
    await busy(world)
    expect((await world.command({ do: "update", args: [world.release("2.0.0")], die: "on hold" })).killed).toBe(true)
    const note = join(world.where.admin, "update.json")
    for (const text of ["{\"v\":", "", "{}", "[]", "null", '{"v":1,"id":"x","from":"1.0.0","to":"2.0.0"}']) {
      writeFileSync(note, text)
      const { code, said } = await world.command({ do: "backup" })
      expect([text, code, said.includes(`is damaged: ${note}`), said.includes(`sudo rm ${note}`)]).toEqual([text, 1, true, true])
    }
    writeFileSync(note, '{"v":2}')
    expect((await world.command({ do: "backup" })).said).toContain("A newer Daychain began something here")
    rmSync(note)
    await world.command({ do: "settle" })
    await sound(world, 1)
  })
})

test("without a program and without a note nothing is cleaned up: the copy may be the only good one", async () => {
  await each([null], async (_, world) => {
    await busy(world)
    expect((await world.command({ do: "update", args: [world.release("2.0.0")], die: "came up" })).killed).toBe(true)
    expect((await world.command({ do: "settle", die: "undo: no program" })).killed).toBe(true)
    rmSync(join(world.where.admin, "update.json"))
    const { code, said } = await world.command({ do: "backup" })
    expect([code, said.includes("Nothing was cleaned up")]).toEqual([1, true])
    expect(readdirSync(world.where.data).filter(name => name.startsWith("before-"))).toHaveLength(1)
  })
})

test("one that was stopped stays stopped, and one that is broken can be mended by an update", async () => {
  await each(["stopped", "broken"], async (kind, world) => {
    if (kind === "broken") world.behaviour = { "1.0.0": { falls: 60 } }
    await world.start()
    await Bun.sleep(300)
    if (kind === "stopped") await world.stop()
    const { data } = await world.command({ do: "update", args: [world.release("2.0.0")] })
    expect(data["result"]).toBe("updated")
    if (kind === "stopped") {
      expect(await world.state()).toBeNull()
      await world.start()
    }
    await sound(world, 2)
  })
})

test("two commands at once, and the command and its helper killed at any moment", async () => {
  await each([null, ...Array(EVERY ? 60 : 11).keys()], async (round, world) => {
    await busy(world)
    const file = world.release("2.0.0"), first = world.begin({ do: "update", args: [file], ...(round === null ? { limits: { watchMs: 5_000 } } : {}) })
    if (round === null) {
      await world.until(state => state?.holds.includes("update") ?? false)
      const second = await world.command({ do: "backup" })
      expect(second.said).toContain("Another server command is working on this factory")
      await first.exited
      return sound(world, 2)
    }
    await Bun.sleep(100 + Math.random() * 550)
    const helpers = Bun.spawnSync(["pgrep", "-P", String(first.pid)]).stdout.toString().split("\n").filter(Boolean).map(Number)
    first.kill("SIGKILL")
    // On Linux the helper goes with its command. Where it does not, the next one waits for it.
    if (round % 2) for (const pid of helpers) try { process.kill(pid, "SIGKILL") } catch { /* It was done. */ }
    await first.exited
    if (round % 3 === 0) await world.reboot()
    await world.command({ do: "settle" })
    await sound(world, existsSync(join(world.where.program, "versions/2.0.0")) ? 2 : 1)
  })
})
