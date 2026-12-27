// Drives the installed programs against a played model. Nothing here needs a
// sign-in or costs anything. A program that is not installed is skipped by name;
// DAYCHAIN_TEST_PI can point at a pi that is not on the PATH.

import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { HarnessProvider, SessionEvent } from "../../src/contract.ts"
import { minimalEnv } from "../../src/harness/child.ts"
import { claudeProvider } from "../../src/harness/claude.ts"
import { codexProvider } from "../../src/harness/codex.ts"
import { piProvider } from "../../src/harness/pi.ts"
import { onlyNotInstalled, type ProgramOptions } from "../../src/harness/program.ts"
import { type RunOptions, runSession } from "../../src/harness/run.ts"
import { systemClock } from "../../src/tools/clock.ts"
import { coder, factory, folderComputer } from "../tools/support.ts"
import { playedModel, type Turn } from "./model.ts"

const clock = systemClock()
let base = ""
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "daychain-harness-"))
  mkdirSync(join(base, "codex"))
})
afterAll(() => rmSync(base, { recursive: true, force: true }))

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

type Case = { id: string; file: string | null; model: string; steer: boolean; /** Arguments without which the lock is open, and how many values follow. */ keys: string[]; own: string; make(options: ProgramOptions & { gateway: { url: string; key: string } }): HarnessProvider }
const cases: Case[] = [
  { id: "claude", file: Bun.which("claude"), model: "haiku", steer: true, keys: ["--tools"], own: "Bash", make: claudeProvider },
  { id: "codex", file: Bun.which("codex"), model: "gpt-5.6-luna", steer: false, keys: ["model_catalog_json"], own: "exec", make: (options) => codexProvider({ ...options, home: join(base, "codex") }) },
  { id: "pi", file: process.env["DAYCHAIN_TEST_PI"] ?? Bun.which("pi"), model: "any", steer: true, keys: ["--no-builtin-tools", "--tools"], own: "bash", make: piProvider },
]

const handover = { status: "done", blockedBecause: "", handoff: { summary: "Changed a.", done: ["a"], notDone: [], issues: [], files: ["src/a.ts"], next: "" } }

for (const one of cases) {
  describe.skipIf(one.file === null)(`${one.id}${one.file === null ? " (not installed)" : ""}`, () => {
    let sharedScratch = ""
    beforeAll(() => {
      sharedScratch = join(base, `${one.id}-scratch`)
      mkdirSync(sharedScratch)
    })

    async function start(turns: Turn[], over: Partial<RunOptions> = {}, program: Partial<ProgramOptions> = {}) {
      const model = playedModel(turns)
      const provider = one.make({ command: [one.file!], env: minimalEnv(process.env), scratch: sharedScratch, clock, gateway: { url: model.url, key: "gateway-key" }, ...program })
      const box = folderComputer({ "src/a.ts": "a = 1\n", "README.md": "keep" }, { "npm test": { stdout: "all good" } })
      await box.ready
      const hub = factory()
      cleanups.push(hub.server.stop, model.stop, box.computer.destroy)
      const events: SessionEvent[] = []
      const run = runSession({ provider, server: hub.server, ledger: hub.ledger, clock, grant: coder(), computer: box.computer, pick: { harness: one.id, model: one.model, effort: "" }, system: "SYSTEM-MARK", brief: "BRIEF-MARK", limits: { minutes: 1, turns: 30, usd: 1 }, onEvent: (event) => void events.push(event), ...over })
      return { ...hub, ...box, model, provider, run, events }
    }
    const until = async (holds: () => boolean) => {
      for (let i = 0; i < 1500 && !holds(); i++) await Bun.sleep(10)
      expect(holds()).toBe(true)
    }

    test("probe measures the lock on the installed version", async () => {
      const { provider, run } = await start([{ text: "hello" }])
      expect(await provider.probe()).toMatchObject({ ok: true, reason: "", steer: one.steer, metered: true, version: expect.stringMatching(/\d+\.\d+/) })
      await run.done
    }, 30_000)

    test("does a whole task through the factory's tools and cannot leave its grant", async () => {
      const { run, calls, messages, text, model, events } = await start([
        { call: "read", args: { path: "src/a.ts" } },
        { call: "edit", args: { path: "src/a.ts", old: "1", new: "2" } },
        { call: "run", args: { check: "test" } },
        { call: "read", args: { path: "~/.ssh/id_rsa" } },
        { call: "write", args: { path: "README.md", content: "bad" } },
        { call: "say", args: { to: ["Zelda"], about: "The greeting", text: "Ready.", answer: false } },
        { call: "finish", args: handover },
      ])
      const result = await run.done
      expect(result).toMatchObject({ end: "done", handoff: { derived: false, summary: "Changed a.", commands: [{ command: ["npm", "test"], exitCode: 0 }] } })
      expect(result.tokens.fresh).toBeGreaterThanOrEqual(600)
      expect(await text("src/a.ts")).toBe("a = 2\n")
      expect(await text("README.md")).toBe("keep")
      expect(messages).toMatchObject([{ from: "agent:coder-1", text: "Ready." }])
      expect(calls.map(({ tool, denied }) => [tool, denied])).toEqual([["read", false], ["edit", false], ["run", false], ["read", true], ["write", true], ["say", false], ["finish", false]])
      expect(events.filter((event) => event.type === "tool").map((event) => event.name).slice(0, 3)).toEqual(["read", "edit", "run"])
      expect(events.at(-1)!.type).toBe("ended")
      const sent = JSON.stringify(model.asked[0]!.body)
      expect(sent).toContain("SYSTEM-MARK")
      expect(sent).toContain("BRIEF-MARK")
      expect(JSON.stringify(model.asked[1]!.body)).toContain("a = 1")
      expect(readdirSync(sharedScratch)).toEqual([])
    }, 30_000)

    test("a program that still has its own tools is refused and never starts", async () => {
      // Stands for a new version in which a flag no longer works.
      const loose = join(base, `${one.id}-loose`)
      writeFileSync(loose, `#!/bin/bash\nargs=()\nwhile [ $# -gt 0 ]; do case "$1 $2" in ${one.keys.map((key) => (key.startsWith("--") ? `"${key} "*` : `"-c ${key}="*`)).join("|")}) ${one.id === "pi" ? '[ "$1" = --tools ] && shift; shift' : "shift 2"};; *) args+=("$1"); shift;; esac; done\nexec ${JSON.stringify(one.file)} "\${args[@]}"\n`)
      chmodSync(loose, 0o755)
      const { run, model, provider } = await start([], {}, { command: [loose] })
      const result = await run.done
      expect(result.end).toBe("unavailable")
      // Some programs name their tools before they ask a model anything, and are refused right there.
      expect(result.detail).toMatch(/(still offers the model|started with) tools of its own/)
      expect(result.detail).toContain(one.own)
      expect(model.asked).toHaveLength(0)
      expect((await provider.probe()).ok).toBe(false)
    }, 30_000)

    test("a working session stops within ten seconds, and nothing of it is left", async () => {
      const { run, model, events, ledger } = await start([{ hang: true }])
      await until(() => model.asked.length === 1)
      // Some programs rename themselves, so they are found as children of this process.
      const mine = () => Bun.spawnSync(["ps", "-axo", "ppid=,args="]).stdout.toString().split("\n").filter((line) => line.trim().startsWith(`${process.pid} `) && !line.includes("ps -axo"))
      expect(mine().length).toBeGreaterThan(0)
      // Neither the token nor the key may be readable in the list of processes.
      expect(mine().join("\n")).not.toMatch(/gateway-key|Bearer [A-Za-z0-9_-]{20}/)
      const at = Date.now()
      await run.stop("A person stopped it.")
      const result = await run.done
      expect(Date.now() - at).toBeLessThan(10_000)
      expect(result).toMatchObject({ end: "stopped", detail: "A person stopped it.", handoff: { derived: true } })
      expect(events.at(-1)).toMatchObject({ type: "ended", why: "stopped" })
      expect(mine()).toEqual([])
      expect(readdirSync(sharedScratch)).toEqual([])
      expect(() => ledger.of(1)).toThrow("no open session")
    }, 30_000)

    test("a message reaches a working session, or is refused in plain words", async () => {
      let release = () => {}
      const slow = folderComputer({ "src/a.ts": "x" }, { "npm test": () => new Promise((resolve) => (release = () => resolve({ stdout: "ok" }))) })
      await slow.ready
      cleanups.push(slow.computer.destroy)
      const { run, model } = await start([{ call: "run", args: { check: "test" } }, { text: "Understood." }, { text: "Understood." }], { computer: slow.computer })
      await until(() => slow.ran.length === 1)
      if (one.steer) await run.send("STEER-MARK: use tabs.")
      else await expect(run.send("x")).rejects.toThrow("cannot take a message while it works")
      release()
      expect((await run.done).end).toBe("no_finish")
      if (one.steer) expect(JSON.stringify(model.asked.at(-1)!.body)).toContain("STEER-MARK: use tabs.")
      await expect(run.send("late")).rejects.toThrow()
    }, 30_000)

    test("a model that cannot be used is reported as unavailable, not as a failure of the task", async () => {
      const { run } = await start(Array.from({ length: 40 }, () => ({ status: 401, message: "no such key" })))
      const result = await run.done
      expect(result.end).toBe("unavailable")
      expect(result.detail.length).toBeGreaterThan(5)
    }, 30_000)

    test("without the factory's tools a session does not go on", async () => {
      const model = playedModel([{ text: "I will just guess." }])
      cleanups.push(model.stop)
      const provider = one.make({ command: [one.file!], env: minimalEnv(process.env), scratch: sharedScratch, clock, gateway: { url: model.url, key: "k" } })
      const session = provider.start({ attempt: 1, pick: { harness: one.id, model: one.model, effort: "" }, system: "s", brief: "b", tools: { url: "http://127.0.0.1:9/mcp", token: "t" }, limits: { minutes: 1, turns: 5, usd: 1 } })
      const events: SessionEvent[] = []
      for await (const event of session.events) events.push(event)
      const end = events.at(-1) as Extract<SessionEvent, { type: "ended" }>
      // Codex refuses to start by itself, which reads as a crash. Both are reasons outside the task.
      expect(end.why).toBe(one.id === "codex" ? "crash" : "unavailable")
    }, 30_000)

    test.skipIf(one.id !== "pi")("a provider that holds the line and never answers is given up on, but not while a tool is at work", async () => {
      const { run, provider, model } = await start([{ hang: true }], {}, { silentMs: 3_000 }), at = Date.now()
      expect(await run.done).toMatchObject({ end: "unavailable", detail: "Nothing came back for 3 seconds, so it was given up." })
      expect(model.asked).toHaveLength(1)
      expect(Date.now() - at).toBeLessThan(20_000)
      expect(readdirSync(sharedScratch)).toEqual([])
      // The next time it gets twice as long, because it may only have been slow.
      const again = provider.start({ attempt: 2, pick: { harness: one.id, model: one.model, effort: "" }, system: "s", brief: "b", tools: { url: "http://127.0.0.1:9/mcp", token: "t" }, limits: { minutes: 1, turns: 5, usd: 1 } })
      await again.stop("enough")

      const slow = folderComputer({ "src/a.ts": "x" }, { "npm test": () => Bun.sleep(5_000).then(() => ({ stdout: "ok" })) })
      await slow.ready
      cleanups.push(slow.computer.destroy)
      const busy = await start([{ call: "run", args: { check: "test" } }, { call: "finish", args: handover }], { computer: slow.computer }, { silentMs: 3_000 })
      expect((await busy.run.done).end).toBe("done")
    }, 40_000)

    test("turns are limited while it works", async () => {
      const { run, calls } = await start(Array.from({ length: 50 }, () => ({ call: "read", args: { path: "src/a.ts" } })), { limits: { minutes: 1, turns: 3, usd: 1 } })
      expect(await run.done).toMatchObject({ end: "limit", detail: "It used more than the 3 turns it was allowed." })
      expect(calls.length).toBeLessThan(8)
    }, 30_000)
  })
}

test("a program that is not there is reported, and the session ends at once", async () => {
  const provider = claudeProvider({ command: ["no-such-program"], env: { PATH: "/usr/bin" }, scratch: base, clock })
  expect(await provider.probe()).toMatchObject({ ok: false, reason: "no-such-program is not installed." })
  // Who reads it has to install something then, and has nothing to sign in to. Several are said one after the other.
  expect(["Garden shop: pi is not installed.", "claude is not installed. /Users/anna/My Programs/codex is not installed.", "Nobody is signed in to Codex.", "codex has no sign-in. pi is not installed.", "pi is not installed. Nobody is signed in to Codex.", ""].map(onlyNotInstalled)).toEqual([true, true, false, false, false, false])
})

test.skipIf(cases[1]!.file === null)("codex refuses a folder with personal instructions", async () => {
  const home = join(base, "personal")
  mkdirSync(home)
  writeFileSync(join(home, "AGENTS.md"), "private")
  const provider = codexProvider({ command: [cases[1]!.file!], env: minimalEnv(process.env), scratch: base, clock, home })
  expect((await provider.probe()).reason).toContain("contains AGENTS.md")
})
