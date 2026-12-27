// What the service gives to a part, for tests without the service: calls go to a client, a sign-in is one of two known words.

import type { Caller, Client, Inside, Peer } from "../contract"
import { problem } from "../ends"
import { NOW } from "./garden"

export const PEER: Peer = { from: "127.0.0.1", here: true, surface: "agent", timeout() {} }
export const grant = { role: "member" as const, may: ["work"], projects: null, limits: { usdPerDay: 10, usdPerGoal: 5, goalsPerDay: 10, callsPerMinute: 120, hours: null }, ends: NOW + 90 * 86_400_000 }
export const callers: Record<string, Caller> = {
  program: { kind: "program", person: { id: "anna", name: "Anna", role: "member" }, program: { id: "claude-code-anna", name: "Claude Code for Anna", grant }, signIn: "s_1", surface: "agent", says: null },
  other: { kind: "program", person: { id: "ben", name: "Ben", role: "member" }, program: { id: "codex-ben", name: "Codex for Ben", grant }, signIn: "s_2", surface: "agent", says: null },
  person: { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, signIn: "s_3", surface: "browser" },
}
export function insideFor(client: Client, more: Partial<Inside> = {}): Inside {
  return {
    api: { fetch: async () => null, call: (_caller, name, input, options) => client.any(name, input, options), offered: () => [], async close() {} },
    async callerOf(request) { const word = /^Bearer (\w+)$/.exec(request.headers.get("authorization") ?? "")?.[1]; return word === undefined ? { kind: "nobody", here: false, surface: "agent" } : callers[word] ?? problem("signed-out", "This sign-in is not known.") },
    proofs: { who: async () => null, of: () => [], challenge: () => ({ challenge: "", allow: [] }), wrong: async () => "not here" },
    signIns: { give: () => ({ access: "", renew: null, ends: 0 }), renew: () => null, end() {}, trusted: () => null },
    name: () => "Garden factory", addresses: () => ["https://factory.example.com"], version: "0.0.0", now: () => NOW, ...more,
  }
}
