// @vitest-environment node
// The page shows what `daychain connect` in integrations/ really does, so the list has to be made anew when that changes.

import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { FIRST_GRANT } from "../../../api/contract"
import { DAY, firstGrant } from "../../src/people/allowed"
import { settingsFor } from "../../src/people/programs"

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

describe("the programs that can be connected", () => {
  it("are the ones of integrations/, word for word", () => {
    const now = execFileSync("bun", [at("./programs.ts"), "--print"], { encoding: "utf8", timeout: 20_000 })
    expect(readFileSync(at("../../src/people/programs.ts"), "utf8"), 'run "bun dev/people/programs.ts"').toBe(now)
  }, 25_000)
  it("give any other program settings that can be read", () => {
    expect(JSON.parse(settingsFor("night-helper"))).toEqual({ mcpServers: { daychain: { command: "daychain", args: ["mcp", "--as", "night-helper"] } } })
  })
  it("get at first what the factory proposes", () => {
    const { days, ...grant } = FIRST_GRANT
    expect(firstGrant(5)).toEqual({ ...grant, may: [...grant.may], ends: 5 + days * DAY })
  })
})
