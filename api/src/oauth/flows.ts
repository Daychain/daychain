// Somebody at a browser wants to let a program in. Between "the program sent me here" and "the person said yes" the factory has to remember a
// few things. The person's page and the way back belong together here:
//
//   The request to be let in is made only after a passkey has shown who is there. Otherwise anybody on the internet could fill the person's list.
//   The code goes to the very page on which the yes was given, and nowhere else. Otherwise somebody could begin at home, send the person the
//   four letters, and be let in by a yes that was meant for something else.

import { FIRST_GRANT, SETS, type Ask, type Grant, type Id, type Inside, type Problem } from "../../contract"
import { problem } from "../../ends"
import type { Output } from "../../operations"
import { cut } from "../words"
import { whereTo, type OutsideClient } from "./clients"
import { createCodes, type Codes } from "./codes"
import { random, sha256, shortly } from "./where"

export type Flow = { id: string; client: OutsideClient; back: string; state: string | null; challenge: string; resource: string; scope: keyof typeof SETS; address: string; ask: { id: Id; proof: string } | null }
export type Flows = {
  codes: Codes
  begin(o: Omit<Flow, "id" | "ask">): Flow
  get(id: string): Flow | null
  /** The request, made once for each flow. */
  ask(flow: Flow): Promise<{ ask: Ask } | { problem: Problem }>
  /** Where the browser goes now. */
  end(flow: Flow, yes: boolean): Promise<string>
}
const FLOW_MS = 15 * 60_000
/** Private calls: nobody is signed in yet, and the one who asks is the factory itself. */
const NOBODY = { kind: "nobody", here: true, surface: "browser" } as const

export const backTo = (o: { back: string; state: string | null; address: string }, said: Record<string, string>): string => {
  const url = new URL(o.back)
  for (const [name, value] of Object.entries({ ...said, ...(o.state === null ? {} : { state: o.state }), iss: o.address })) url.searchParams.set(name, value)
  return url.href
}
/** Our own sentence about who that is, with their name in it. */
export const saysOf = (client: OutsideClient, back: string): string => cut(`${client.name} (${client.at ? `described at ${client.at}` : "nobody vouches for this name"}), goes back to ${whereTo(back)}`, 200)

const made = new WeakMap<Inside, Flows>()
export function flowsOf(inside: Inside): Flows {
  const before = made.get(inside)
  if (before) return before
  const kept = shortly<Flow>(FLOW_MS, 200, () => inside.now()), codes = createCodes({ now: () => inside.now(), signIns: inside.signIns })
  const flows: Flows = {
    codes, get: id => kept.get(id),
    begin(o) { const flow: Flow = { ...o, id: random(), ask: null }; kept.put(flow.id, flow); return flow },
    async ask(flow) {
      const proof = random(), { days, ...first } = FIRST_GRANT
      const grant = { ...first, role: flow.scope === "look" ? "viewer" : first.role, may: [flow.scope], ends: inside.now() + days * 86_400_000 } as Grant
      const answer = await inside.api.call(NOBODY, "programs.request", { kind: flow.client.kind, says: saysOf(flow.client, flow.back), grant, check: sha256(proof) }, { key: random() })
      if (answer.got === "problem") return { problem: answer.problem }
      const ask = answer.got === "ask" ? answer.ask : answer.got === "data" ? answer.data as Ask : null
      if (!ask) return { problem: problem("broken", "The request to be let in could not be made.") }
      flow.ask = { id: ask.id, proof }
      return { ask }
    },
    async end(flow, yes) {
      kept.take(flow.id)
      const no = (why: string): string => backTo(flow, { error: "access_denied", error_description: why })
      if (!yes || !flow.ask) return no("The person said no.")
      const answer = await inside.api.call(NOBODY, "programs.fetch", { ask: flow.ask.id, proof: flow.ask.proof }, { key: random() })
      if (answer.got !== "data") return no("The factory did not let it in.")
      const { program } = answer.data as Output<"programs.fetch">
      return backTo(flow, { code: codes.make({ client: flow.client.id, back: flow.back, challenge: flow.challenge, resource: flow.resource, program: program.id, scope: flow.scope }) })
    },
  }
  made.set(inside, flows)
  return flows
}
