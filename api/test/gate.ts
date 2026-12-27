// A factory's gate for tests: real proofs in a store of its own, and small stand-ins for the few operations that the person's page and the
// sign-in from outside use. Sign-ins are kept in memory, so a test can look at what was given and ended.

import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Answer, Ask, Caller, Id, Inside, PersonProof, Program, Who } from "../contract"
import { problem } from "../ends"
import { fault, isName, operation, type Name } from "../operations"
import type { More } from "../src/pages"
import { createProofs, type Watch } from "../src/proofs"
import { openApiStore } from "../src/store"
import { NOW } from "./garden"
import { grant } from "./inside"

export const PEOPLE: Record<string, Who> = { anna: { id: "anna", name: "Anna", role: "owner" }, ben: { id: "ben", name: "Ben", role: "viewer" } }
const sha = (text: string): string => new Bun.CryptoHasher("sha256").update(text).digest("base64url")
export type Gate = Inside & More & { proofs: Watch; asks: Map<string, Ask & { check?: string }>; calls: { caller: Caller; name: string; input: any }[]; given: Map<string, { program: Id; client: string; kind: "access" | "renew"; resource: string }>; programs: Program[]; time: { now: number }; add(over?: Partial<Ask>): Ask; end(): void }

export function gate(addresses: string[] = ["https://factory.example.com"]): Gate {
  const folder = mkdtempSync(join(tmpdir(), "daychain-gate-")), store = openApiStore(join(folder, "api.db")), time = { now: NOW }, now = (): number => time.now, asks: Gate["asks"] = new Map(), calls: Gate["calls"] = [], given: Gate["given"] = new Map(), programs: Program[] = []
  const proofs = createProofs({ store, now, addresses: () => addresses }), data = (value: unknown): Answer => ({ got: "data", data: value, version: null, mark: null }), no = (...of: Parameters<typeof problem>): Answer => ({ got: "problem", problem: problem(...of) })
  const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"
  const add = (over: Partial<Ask> = {}): Ask => {
    const n = asks.size, does = over.does ?? ["Puts release 14 of \"Garden shop\" in front of customers."]
    const ask: Ask = { id: `ask_${n + 1}`, code: `K7Q${LETTERS[n]}`, operation: "releases.go_live", input: { project: "garden-shop", release: "R14" }, project: "garden-shop", by: { kind: "program", id: "claude-code-anna", name: "Claude Code for Anna", for: "Anna", through: "agent" }, does, costs: null, words: null, seen: sha(JSON.stringify([n, does])), made: now() - 180_000, ends: now() + 900_000, state: "open", settledBy: null, carried: null, result: null, ways: [], ...over }
    asks.set(ask.code, ask)
    return ask
  }
  const find = (key: string): (Ask & { check?: string }) | undefined => asks.get(key) ?? [...asks.values()].find(it => it.id === key)
  const handlers: Partial<Record<Name, (input: any, caller: Caller) => Promise<Answer>>> = {
    "asks.get": async (input, caller) => { const ask = find(input.ask); return ask && caller.kind === "person" && caller.person.role !== "viewer" ? data(ask) : no("not-found", "There is no request with this id or code.") },
    "asks.settle": async (input: { ask: string; seen: string; yes: boolean; proof?: PersonProof }, caller) => {
      const ask = find(input.ask)!
      if (caller.kind !== "person") return no("person-only", "Only a person can answer this.")
      if (ask.state !== "open") return no("settled", "It is settled already.")
      if (input.seen !== ask.seen) return no("changed", "This is not what you saw. Read it again before you say yes.")
      if (input.yes) { const wrong = input.proof ? await proofs.wrong(caller.person.id, ask.seen, input.proof) : "A yes needs a proof."; if (wrong) return no("wrong", wrong) }
      ask.state = input.yes ? "yes" : "no"
      ask.settledBy = { kind: "person", id: caller.person.id, name: caller.person.name, for: null, through: "browser" }
      return data(ask)
    },
    "programs.request": async (input, caller) => (caller.kind === "nobody" && caller.here ? { got: "ask", ask: Object.assign(add({ operation: "programs.create", does: [`Lets ${JSON.stringify(input.says)} in, for you.`], input, by: { kind: "service", id: "nobody", name: input.says, for: null, through: "call" } }), { check: input.check }) } : no("only-here", "Only here.")),
    "programs.fetch": async (input, caller) => {
      const ask = find(input.ask)
      if (caller.kind !== "nobody" || !caller.here || !ask || ask.state !== "yes") return no("not-now", "Nobody has said yes yet.")
      if (sha(input.proof) !== ask.check) return no("not-allowed", "This is not the program that asked.")
      const it = ask.input as { kind: Program["kind"]; says: string; grant: Program["grant"] }, program = { id: `${it.kind}-anna`, name: "Claude for Anna", for: { id: "anna", name: "Anna", role: "owner", added: 1, removed: null }, kind: it.kind, says: it.says, trusts: null, grant: it.grant, made: now(), used: null, usedToday: { usd: 0, goals: 0, calls: 0 }, state: "on" } as Program
      programs.push(program)
      return data({ token: `dcp_${"k".repeat(43)}`, program })
    },
    "invites.accept": async (input: { code: string }) => (input.code === "ABCD-EFGH" ? data({ token: "person-anna", device: { id: "d", name: "x" } }) : no("wrong", "This code does not count.")),
    "proofs.add": async (input, caller) => {
      if (caller.kind !== "person") return no("person-only", "Only a person.")
      if (proofs.has(caller.person.id)) { const wrong = input.proof ? await proofs.wrong(caller.person.id, proofs.ownDigest(caller.person.id), proofs.read(input.proof)) : "Show with a way that you have already that it is you."; if (wrong) return no("wrong", wrong) }
      try { return data(await proofs.add(caller.person.id, input)) } catch (error) { return no("wrong", (error as Error).message) }
    },
  }
  const signIns: Inside["signIns"] = {
    give(program, { client, resource, renew }) { const access = `dcp_${sha(`${given.size}a`)}`, again = renew ? `dcr_${sha(`${given.size}r`)}` : null; given.set(access, { program, client, kind: "access", resource }); if (again) given.set(again, { program, client, kind: "renew", resource }); return { access, renew: again, ends: now() + 3_600_000 } },
    renew(token, client) { const it = given.get(token); if (it?.kind !== "renew" || it.client !== client) return null; given.delete(token); return signIns.give(it.program, { client, resource: it.resource, renew: true }) },
    end(token) { given.delete(token) },
    trusted: ({ repository, workflow, branch }) => (repository === "garden/shop" && workflow === "factory.yml" && branch === "main" ? { ...programs[0], id: "action-shop", grant } as Program : null),
  }
  return {
    asks, calls, given, programs, time, add, proofs, signIns,
    person: id => PEOPLE[id] ?? null,
    api: { fetch: async () => null, offered: () => [], async close() {}, async call(caller, name, input) { calls.push({ caller, name, input }); const wrong = isName(name) ? fault(operation(name).in, input) : { says: "?" }; return wrong ? no("wrong", wrong.says) : handlers[name as Name]?.(input, caller) ?? no("not-built", name) } },
    async callerOf(request) { const token = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1]; return token === "person-anna" ? { kind: "person", person: PEOPLE.anna!, signIn: "s_1", surface: "browser" } : problem("signed-out", "This sign-in is not known.") },
    name: () => "Garden factory", addresses: () => addresses, version: "0.0.0", now,
    end() { store.close(); rmSync(folder, { recursive: true, force: true }) },
  }
}
