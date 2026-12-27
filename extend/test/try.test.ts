// The program to try it with, as somebody types into it. Only what needs no network.

import { expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"

async function typed(...lines: string[]): Promise<{ said: string; folder: string; code: number }> {
  const child = Bun.spawn([process.execPath, "--no-install", join(import.meta.dir, "../bin/try.ts")], { stdin: "pipe", stdout: "pipe", stderr: "pipe", env: { ...process.env, NO_COLOR: "1" } }), decoder = new TextDecoder()
  let said = "", next = 0
  for await (const part of child.stdout) {
    said += decoder.decode(part, { stream: true })
    const house = /at (http:\/\/127\.0\.0\.1:\d+)\/npm\. Its key is (\S+)/.exec(said)
    if (!house || next) continue
    for (; next < lines.length; next++) child.stdin.write(`${lines[next]!.replace("{house}", house[1]!).replace("{key}", house[2]!)}\n`)
    await child.stdin.end()
  }
  return { said, folder: /factory for trying things out is at (\S+)/.exec(said)![1]!, code: await child.exited }
}

test("a key, a connector, an agent, a wish and a setting, and nothing is left", async () => {
  const { said, folder, code } = await typed(
    "help", "nonsense", "connectors:add {house}/npm --like npm --name house --key HOUSE_NPM --tools get_package --roles coder", "key:add HOUSE_NPM --host 127.0.0.1 --about packages", "{key}",
    "connectors:add {house}/npm --like npm --name house --key HOUSE_NPM --tools get_package --roles coder", "no", "connectors:list",
    "connectors:add {house}/npm --like npm --name house --key HOUSE_NPM --tools get_package --roles coder", "yes", 'agent coder house.get_package {"name": "plant-names"}', "agent reviewer", "house",
    "wishes:add Nobody knows how notes on a release are written here.", "wishes:build W1", "wishes:settle W1", "yes", "agent coder", "settings:set limits.slots many", "settings:set limits.slots 3", "yes", "settings:get limits.slots", "quit",
  )
  expect(code).toBe(0)
  const at = (text: string): number => { const found = said.indexOf(text); if (found < 0) throw new Error(`"${text}" is not in:\n${said}`); return found }
  expect(at('There is no "nonsense"')).toBeLessThan(at("daychain key:add HOUSE_NPM"))
  expect(at("Nothing was changed.")).toBeLessThan(at("Nothing is connected."))
  expect(at("Nothing is connected.")).toBeLessThan(at("house is connected."))
  at("plant-names 1.2.0: Latin names of garden plants.")
  at("/npm/plant-names/latest  with the right key")
  // A person missed it, so it is for everybody who makes things.
  at('A new skill, "release-notes", for explorer, planner, coder, senior, rescuer.')
  at("You said that it is missing.")
  at("It is in, and counts from the next session on.")
  at("release-notes")
  at('"many" does not fit "Agents at the same time"')
  at("Agents at the same time: 3")
  expect(existsSync(folder)).toBe(false)
}, 60_000)
