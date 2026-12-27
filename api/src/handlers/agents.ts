// Agents, their tries, and speaking to one that works.

import type { At, MakeOwns, Port } from "../kit"
import { isRefusal, refuse } from "../refuse"
import { whole } from "../words"
import { act, noteOf, paged, read, whoOf, will } from "./shared"

/** The engine says no to one that has ended too, but with the code for everything it refuses. This says when it can help to look again. */
async function mustRun(port: Port, attempt: number, at: At): Promise<void> {
  const { attempt: now } = await port.read("attempts.get", { project: port.id, attempt }, at.signal)
  if (now.ended !== null) refuse("not-now", `Attempt ${attempt} has ended: ${now.outcome}.`, { now })
}

export const agentOwns: MakeOwns = kit => ({
  "attempts.list": read(kit, "attempts.list"), "attempts.get": read(kit, "attempts.get"), "agents.list": read(kit, "agents.list"), "agents.get": read(kit, "agents.get"), "attempts.brief": read(kit, "attempts.brief"), "attempts.compare": read(kit, "attempts.compare"),
  "computers.list": {
    async run(input, at) {
      const ports = kit.ports(whoOf(at.caller)).filter(port => port.can("computers.list"))
      // One engine that is silent hides nothing of the others. When none of them answers, its reason is the answer.
      const all = await Promise.all(ports.map(port => port.read("computers.list", { limit: 200 }, at.signal).then(part => part.items, (error: unknown) => { if (isRefusal(error)) return error; throw error }))), found = all.filter(part => Array.isArray(part))
      const [no] = all.filter(isRefusal)
      if (no && !found.length) throw no
      return paged(found.flat().sort((a, b) => a.since - b.since), input, computer => computer.id)
    },
  },
  "agents.message": { async run(input, at) { const port = kit.port(at); await mustRun(port, input.attempt, at); return { ok: true, says: (await act(port, "agents.message", input, at)).says } }, async would(input, at) { await mustRun(kit.port(at), input.attempt, at); return will(`Tells attempt ${input.attempt}, at its next step: ${whole(input.text)}`) } },
  "agents.stop": { async run(input, at) { const port = kit.port(at); await mustRun(port, input.attempt, at); return { ok: true, says: (await act(port, "agents.stop", input, at)).says } }, async would(input, at) { await mustRun(kit.port(at), input.attempt, at); return will(`Stops attempt ${input.attempt}. What it did not hand in is lost, and its task goes back to the queue.${noteOf(input)}`) } },
})
