// The command people run, with a model that never comes to a verdict.

import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fixture } from "../../fixtures/variants.ts"
import { localDrivers } from "../../src/computer/registry.ts"
import { playedModel } from "./played-model.ts"
import { browserReady, programs, withEyes } from "./support.ts"

setDefaultTimeout(120_000)

const image = "node:26.15.0-bookworm-slim"
const probe = await localDrivers()[0]!.probe()
const root = mkdtempSync(join(tmpdir(), "daychain-command-"))
const program = programs(root).find(({ installed }) => installed)
const missing = program === undefined ? "None of the programs that run a model is installed." : !probe.ok ? probe.reason : !browserReady ? "Chromium is not installed." : Bun.spawnSync(["docker", "image", "inspect", image]).exitCode !== 0 ? `The image ${image} is not on this machine.` : null
if (missing !== null) console.warn(`Skipped: the validate command. ${missing}`)

const played = playedModel(withEyes(() => new Promise(() => {})))
afterAll(() => {
  played.stop()
  rmSync(root, { recursive: true, force: true })
})

function start(change: (project: string) => void) {
  const folder = mkdtempSync(join(root, "run-"))
  const project = join(folder, "project")
  cpSync(fixture("web-list"), project, { recursive: true })
  change(project)
  const { harness, model, env } = program!
  return Bun.spawn([process.execPath, join(import.meta.dir, "../../bin/validate.ts"), project, "--contract", `${fixture("web-list")}.contract.yaml`, "--harness", harness, "--model", model, "--evidence", join(folder, "evidence")], {
    env: { ...process.env, ...env, DAYCHAIN_MODEL_URL: played.url, DAYCHAIN_MODEL_KEY: "played" }, stdout: "pipe", stderr: "pipe",
  })
}

/** Computers that a validation made. */
const computers = () => Bun.spawnSync(["docker", "ps", "-a", "--filter", "label=dev.daychain.lease", "--format", `{{.Names}} {{.Label "dev.daychain.lease"}}`]).stdout.toString().split("\n").filter((line) => line.includes(" validate-"))

describe.skipIf(missing !== null)("the validate command", () => {
  // At once means while the browser is still being opened.
  test.each([["at once", 0], ["during a check", 5000]])("says what it leaves out, and cleans up when it is told to end %s", async (_when, wait) => {
    const before = computers()
    const child = start((project) => writeFileSync(join(project, ".env"), "A=b"))
    let said = ""
    const reader = child.stdout.getReader()
    const decoder = new TextDecoder()
    let stopped = false
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      said += decoder.decode(part.value)
      if (stopped || !said.includes("Checking 4 behaviours")) continue
      stopped = true
      expect(computers().length).toBeGreaterThan(before.length)
      await Bun.sleep(wait)
      child.kill("SIGTERM")
    }
    expect(await child.exited).toBe(130)
    expect(said).toContain("Left out: .env")
    expect(said).toContain("0 hold, 0 do not, 4 not proven")
    expect(said).toMatch(/Digest of its index: [0-9a-f]{64}/)
    expect(computers()).toEqual(before)
  })

  test("does not let a project choose the hosts it may reach", async () => {
    const child = start((project) => writeFileSync(join(project, ".daychain/computer.yaml"), `image: ${image}\nallowHosts: [example.com]\n`))
    expect(await child.exited).toBe(2)
    expect(await new Response(child.stderr).text()).toContain("--allow-host example.com")
  })
})
