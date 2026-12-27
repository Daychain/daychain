// The sign-in of a program on this computer: read from its file, or asked for. Asking happens once and waits for a person. Until then every
// tool of that program says what the person has to do.

import { createHash, randomBytes } from "node:crypto"
import { readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { CLIENT_FILES, type Ask, type Client, type Grant, type KnownFactory, type Problem, type Program } from "../../api/contract"
import { CallError } from "../../api/ends"
import { NoAnswer } from "../../api/src/client"
import type { Desk } from "./connections"
import { clientHome, readPrivate, writePrivate } from "./files"
import { Trouble } from "./trouble"

type Asking = { v: 1; ask: string; code: string; ways: string[]; proof: string; ends: number; refused?: true }

/** The name of a program from what it says of itself: "Claude Code 2.1" → claude-code. */
export const programName = (says: string): string => {
  const name = says.replace(/\s+v?\d[\w.+-]*$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60)
  // Two that call themselves something else than their command. The name is only for the file of the sign-in on this computer.
  return name === "visual-studio-code" ? "vscode" : name.includes("copilot") ? "copilot" : name
}
const kinds: Record<string, Program["kind"]> = { "claude-code": "claude-code", codex: "codex", claude: "claude", "claude-desktop": "claude" }
export const kindOf = (program: string): Program["kind"] => kinds[program] ?? "agent"

const file = (desk: Desk, factory: KnownFactory, as: string): string => join(clientHome(desk.env), CLIENT_FILES.programs, factory.id, `${as}.asking`)
function asking(desk: Desk, factory: KnownFactory, as: string): Asking | null {
  try { const found = JSON.parse(readPrivate(file(desk, factory, as)) ?? "null") as Asking | null; return found?.v === 1 && found.ends > Date.now() ? found : null } catch { return null }
}

const tell = (factory: KnownFactory, it: Asking): string => `This program is not let in at ${factory.name} yet. Tell the person: to let it in, run "daychain confirm ${it.code}" in a terminal of their own.${it.ways.length ? ` Other ways: ${it.ways.join(" ")}` : ""} The person decides it. You cannot confirm it for them. Then try again.`

/** Asks for a sign-in, and keeps what is needed to fetch it later: also another command, or the program itself, can do that after the yes. */
export async function request(desk: Desk, factory: KnownFactory, client: Client, as: string, o: { says: string; grant?: Grant }): Promise<{ ask: Ask } | { problem: Problem }> {
  const proof = randomBytes(32).toString("base64url"), answer = await client.ask("programs.request", { kind: kindOf(as), says: o.says.slice(0, 120) || as, check: createHash("sha256").update(proof).digest("base64url"), ...(o.grant ? { grant: o.grant } : {}) })
  if (answer.got === "problem") return { problem: answer.problem }
  const ask = answer.got === "ask" ? answer.ask : answer.got === "data" ? answer.data : null
  if (!ask) throw new Error(`programs.request gave a ${answer.got}.`)
  writePrivate(file(desk, factory, as), `${JSON.stringify({ v: 1, ask: ask.id, code: ask.code, ways: ask.ways.filter(way => !way.startsWith("daychain confirm")), proof, ends: ask.ends } satisfies Asking)}\n`)
  return { ask }
}
/** After the yes: once, with the random value that only this computer has. */
async function fetchIt(desk: Desk, factory: KnownFactory, client: Client, as: string, it: Asking): Promise<Problem | null> {
  const answer = await client.ask("programs.fetch", { ask: it.ask, proof: it.proof })
  if (answer.got === "problem") return answer.problem
  if (answer.got !== "data") throw new Error(`programs.fetch gave a ${answer.got}.`)
  desk.keep(factory, as, answer.data.token, { program: answer.data.program.id, ends: answer.data.program.grant.ends })
  rmSync(file(desk, factory, as), { force: true })
  return null
}
export async function fetchAfterYes(desk: Desk, factory: KnownFactory, client: Client, as: string): Promise<void> {
  if (desk.signInOf(factory, as)) return
  const it = asking(desk, factory, as), problem = it ? await fetchIt(desk, factory, client, as, it) : null
  if (problem) throw new Trouble(problem.detail, problem.next)
}
/** The person said yes at the terminal of the computer on which the program asked: then its sign-in is fetched at once and not when it is next used. */
export async function fetchFor(desk: Desk, factory: KnownFactory, client: Client, ask: string): Promise<void> {
  let names: string[] = []
  try { names = readdirSync(join(clientHome(desk.env), CLIENT_FILES.programs, factory.id)).filter(name => name.endsWith(".asking")).map(name => name.slice(0, -7)) } catch {}
  // When it does not work, the program fetches it itself.
  for (const as of names) { const it = asking(desk, factory, as); if (it?.ask === ask) await fetchIt(desk, factory, client, as, it).catch(() => {}) }
}
export const isAsking = (desk: Desk, factory: KnownFactory, as: string): boolean => readPrivate(file(desk, factory, as)) !== null
/** Ends what was asked for: a yes that nobody fetched becomes a sign-in that can be ended, and an open request gets a no. */
export async function endAsking(desk: Desk, factory: KnownFactory, client: Client, as: string): Promise<void> {
  const it = asking(desk, factory, as), problem = it && !it.refused ? await fetchIt(desk, factory, client, as, it) : null
  if (it && problem?.code === "not-now") { const ask = await client.call("asks.get", { ask: it.ask }); await client.call("asks.settle", { ask: ask.id, seen: ask.seen, yes: false }) }
  dropAsking(desk, factory, as)
}
export const dropAsking = (desk: Desk, factory: KnownFactory, as: string): void => rmSync(file(desk, factory, as), { force: true })

/** Null when it is signed in. Otherwise what to tell the person. */
export async function letIn(desk: Desk, factory: KnownFactory, as: string, says: string): Promise<string | null> {
  if (desk.signInOf(factory, as)) return null
  const before = asking(desk, factory, as)
  if (before?.refused) return `The person refused to let this program in at ${factory.name}. Do not ask again. If they changed their mind, they run: daychain connect ${as}`
  let client
  try {
    client = await desk.bare(factory)
    if (before) {
      const problem = await fetchIt(desk, factory, client, as, before)
      if (!problem) return null
      if (problem.code === "not-now") return tell(factory, before)
      if (problem.code === "settled") { writePrivate(file(desk, factory, as), JSON.stringify({ ...before, refused: true } satisfies Asking)); return `The person refused to let this program in at ${factory.name}.` }
      // Gone, or not known there any more: ask anew.
      if (!["not-found", "gone"].includes(problem.code)) return `${problem.detail} ${problem.next}`
    }
    const asked = await request(desk, factory, client, as, { says })
    if ("problem" in asked) return `This program is not let in at ${factory.name}. ${asked.problem.detail} The person can run: daychain connect ${as}`
    return tell(factory, asking(desk, factory, as)!)
  } catch (error) {
    if (error instanceof CallError) return `${error.problem.detail} ${error.problem.next}`
    if (error instanceof NoAnswer || error instanceof Trouble) return `${error.message}${error instanceof Trouble ? ` ${error.next}` : ""}`
    throw error
  } finally { client?.close() }
}
