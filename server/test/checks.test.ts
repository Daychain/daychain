import { expect, test } from "bun:test"
import { checksOf } from "../src/checks"
import type { Programs } from "../src/engines/programs"

const account = (state: "ok" | "signed-out" | "unknown", says: string) => ({ program: "", state, says, until: null })
const asked = (said: Record<string, ReturnType<typeof account>>) => checksOf({ home: process.cwd(), ports: [], signal: new AbortController().signal, programs: { account: async (id: string) => said[id] ?? null } as Pick<Programs, "account"> })

test("the doctor speaks of the sign-ins that the engines use, not of those of whoever started the service", async () => {
  const lines = await asked({ codex: account("ok", "Codex is signed in."), "claude-code": account("signed-out", "Nobody is signed in to Claude Code.") })
  expect(lines.find(({ what }) => what === "Codex")).toEqual({ what: "Codex", ok: true, must: false, found: "Codex is signed in.", fix: null })
  expect(lines.find(({ what }) => what === "Claude Code")).toMatchObject({ ok: false, must: false, found: "Nobody is signed in to Claude Code.", fix: expect.stringContaining('accounts.sign_in and "claude-code"') })
  expect(lines.map(({ what }) => what)).toEqual(["Git", "Containers", "Claude Code", "Codex", "Room on the disk"])
}, 60_000)
test("one that is not installed is only missed by those who use it", async () => {
  const lines = await asked({ codex: account("unknown", "Codex is not installed on the factory's computer."), "claude-code": account("ok", "Claude Code is signed in.") })
  expect(lines.find(({ what }) => what === "Codex")!.fix).toStartWith("Only needed when workers use it. Install Codex")
}, 60_000)
