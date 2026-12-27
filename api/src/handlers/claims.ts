// Work that changes hands: from a session on somebody's computer to the factory, and a piece of the factory's work to somebody and back again.
// What comes in is a patch or a branch of the project's own repository, and it passes the same checks as the work of an agent.

import type { Output } from "../../operations"
import type { At, MakeOwns, Port } from "../kit"
import { asOf } from "../ports/shape"
import { isRefusal, refuse } from "../refuse"
import { count, few, line, quote, usd, when, whole } from "../words"
import { act, again, could, goalOf, named, noteOf, taskOf, unpriced, whoOf, will } from "./shared"

const HOUR = 3_600_000
/** As much as an engine takes in one call, with room for the rest of it. */
const PATCH = 6_000_000
type Lies = { patch: string; commit?: string } | { branch: string }
type Given = { file?: string; commit?: string; branch?: string }

export const claimOwns: MakeOwns = kit => {
  /** Where the changes lie. Null: none came along. */
  function changes(input: Given, at: At): Lies | null {
    if (input.branch !== undefined && input.file !== undefined) refuse("wrong", "Give the changes as a patch or as a branch, and not both.", { at: "branch" })
    if (input.branch !== undefined) return { branch: input.branch }
    if (input.file === undefined) return input.commit === undefined ? null : refuse("wrong", "A commit says on what a patch was made. There is no patch here.", { at: "commit" })
    const patch = kit.files.text(input.file, { purpose: "handover", who: kit.who(at.caller), most: PATCH })
    if (patch.length > PATCH) refuse("too-large", "This patch is too long to be sent. Commit the changes to a branch of the project's repository and name that.", { at: "file" })
    if (!/^(diff --git |--- )/m.test(patch)) refuse("wrong", "That file is no patch. `git diff --binary` makes one.", { at: "file" })
    return { patch, ...(input.commit === undefined ? {} : { commit: input.commit }) }
  }
  const inWords = (lies: Lies | null): string => (lies === null ? "" : "branch" in lies ? ` The changes on the branch ${quote(lies.branch, 200)} go with it.` : ` A patch goes with it, with ${count((lies.patch.match(/^diff --git /gm) ?? lies.patch.match(/^--- /gm) ?? []).length, "file")}.`)

  /** What somebody needs who goes on with it now: what it is for, what is agreed or asked, and what the last agent left. */
  async function about(port: Port, piece: string, at: At): Promise<{ text: string; taken: Output<"tasks.get">["task"]["taken"]; title: string }> {
    const list = (title: string, lines: readonly string[]): string | null => (lines.length ? `${title}\n${lines.map(one => `- ${one}`).join("\n")}` : null), told = (parts: readonly (string | null)[]): string => parts.filter(Boolean).join("\n\n")
    if (piece.startsWith("G")) {
      const { goal, contract, tasks } = await goalOf(port, piece, at.signal)
      return { taken: goal.taken, title: goal.title, text: told([`${goal.id}: ${goal.title}`, goal.text, list("What will be true when it is done:", (contract?.assertions ?? []).map(({ id, behaviour }) => `${id}: ${behaviour}`)), list("Its tasks:", tasks.filter(({ status }) => status !== "canceled").map(({ id, title, status }) => `${id}: ${title} (${status === "done" ? "merged" : "open"})`))]) }
    }
    const { task, spec, handoffs, findings } = await taskOf(port, piece, at.signal), last = handoffs[0]
    return { taken: task.taken, title: task.title, text: told([`${task.id}: ${task.title}`, spec.goal, list("It is right when:", spec.accept), list("Files that belong to it:", spec.paths), list("Its tests:", spec.testPaths ?? []), spec.check ? `The check that has to pass: ${spec.check}` : null, last ? told([`What the last agent left: ${last.summary}`, list("Not done:", last.notDone), last.next ? `Next: ${last.next}` : null]) : null, list("Faults that are open:", findings.filter(({ state }) => state === "open").map(({ where, what }) => `${where}: ${what}`))]) }
  }
  /** The engine says no to everybody but the one who has it, and knows them by their id. A person reads a name. */
  const theirs = (port: Port, piece: string, at: At) => async (error: unknown): Promise<never> => {
    const taken = isRefusal(error) ? (await about(port, piece, at)).taken : null
    if (taken && `person:${taken.by.for ?? taken.by.id}` !== asOf(whoOf(at.caller).person.id, null)) refuse("refused", `${line(kit.known(taken.by).name)} has ${piece} for now. It is free again ${when(taken.ends, at.now)}.`)
    throw error
  }
  const until = (hours: number | undefined, at: At): number => at.now + (hours ?? 4) * HOUR

  return {
    "work.hand_over": {
      async run(input, at) {
        const port = kit.port(at), base = changes(input, at)
        const text = [input.text, input.done?.length ? `What works already, as whoever hands it over says:\n${input.done.map(one => `- ${one}`).join("\n")}` : null, input.from ? `Handed over from: ${input.from}` : null].filter(part => part !== null).join("\n\n")
        if (text.length > 20_000) refuse("too-large", `Together that is ${text.length} characters, and there is room for 20,000.`, { at: "text" })
        const budgetUsd = input.budgetUsd ?? at.budget ?? undefined, made = await act(port, "goals.create", { title: input.title, text, budgetUsd, base }, at).catch(unpriced(budgetUsd)), goal = made.id ?? refuse("broken", "The engine made a goal and did not say which.")
        if (at.caller.kind === "program") kit.programs.began(at.caller.program.id, { project: port.id, kind: "goal", id: goal, budget: budgetUsd ?? null, cost: 0 })
        if (input.file !== undefined) kit.files.used(input.file)
        return { goal, says: `The factory goes on with it as goal ${goal}.${base === null ? "" : " It begins with the changes that you gave."}` }
      },
      async would(input, at) {
        const port = kit.port(at), base = changes(input, at)
        await could(port, "goals.create", { title: input.title, text: input.text, budgetUsd: input.budgetUsd, base }, at).catch(unpriced(input.budgetUsd))
        return will([`Starts the goal ${whole(input.title)} in ${await named(port, at.signal)}, and the factory goes on where you stopped.${inWords(base)}`, `What it says: ${whole(input.text)}`], input.budgetUsd === undefined ? null : `At most ${usd(input.budgetUsd)}.`)
      },
      spends: async input => ({ goals: 1, usd: input.budgetUsd ?? null }),
      found: again(kit),
    },
    "work.take": {
      async run(input, at) {
        const port = kit.port(at)
        await act(port, "work.take", { ...input, until: until(input.hours, at) }, at).catch(theirs(port, input.piece, at))
        const { text, taken } = await about(port, input.piece, at), { branch, commit, ends } = taken ?? refuse("broken", "The engine gave it to you and does not show it.")
        return { piece: input.piece, text, branch, commit, ends }
      },
      async would(input, at) {
        const port = kit.port(at), { title } = await about(port, input.piece, at), hours = input.hours ?? 4
        await could(port, "work.take", { ...input, until: until(input.hours, at) }, at).catch(theirs(port, input.piece, at))
        return { ...will(`Takes ${quote(input.piece, 60)}, ${quote(title)}, out of the factory for ${hours === 1 ? "one hour" : `${Number.isInteger(hours) ? few(hours) : hours} hours`}. An agent that works on it is stopped, and what it had not handed in is lost. No other begins on it until then.${noteOf(input)}`), stands: ["hours"] }
      },
      found: again(kit),
    },
    "work.return": {
      async run(input, at) {
        const port = kit.port(at), { says } = await act(port, "work.return", { ...input, base: changes(input, at) }, at).catch(theirs(port, input.piece, at))
        if (input.file !== undefined) kit.files.used(input.file)
        return { piece: input.piece, says }
      },
      async would(input, at) {
        const port = kit.port(at), base = changes(input, at), { title, taken } = await about(port, input.piece, at), says = await could(port, "work.return", { ...input, base }, at).catch(theirs(port, input.piece, at))
        return will([`Gives ${quote(input.piece, 60)}, ${quote(title)}, back to the factory.${inWords(base)}`, ...(taken && (taken.by.for ?? taken.by.id) !== whoOf(at.caller).person.id ? [`${line(kit.known(taken.by).name)} has it now, and does not have it any more then.`] : []), `What happens then: ${says}`])
      },
      found: again(kit),
    },
  }
}
