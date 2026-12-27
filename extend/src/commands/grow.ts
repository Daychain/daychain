// What the factory misses, and what it made for itself: see it, have it made now, say
// yes or no, take it out again.

import type { Card, Extended, Id, Missing, Principal, Proposal, Wish } from "../../contract"
import { proposalCard } from "../../grow/card"
import { UNREAD } from "../../grow"
import { count, quote } from "../../plugins/text"
import { type Agree, cardDigest, type Done, fail, person, type Said, valueOf } from "./common"

const STATE: Record<Wish["state"], string> = { collecting: "is being collected", making: "is being made", trying: "is being tried", waiting: "waits for your yes", in: "is in", refused: "you said no", put_aside: "was put aside", taken_out: "was taken out again" }
const wishOf = (whole: Extended, id: Id): Wish => whole.grow.wishes().find(wish => wish.id === id) ?? fail(`there is no wish ${quote(id)}`, "See them with daychain wishes:list.")
/** Of a wish that waits or is in. */
function proposalOf(whole: Extended, id: Id): Proposal {
  const { proposal, state } = wishOf(whole, id)
  return (proposal ? whole.grow.proposal(proposal) : null) ?? fail(`nothing was made for ${id} yet`, state === "collecting" ? "Have it made now with daychain wishes:build." : "Look at the list again.")
}

export function growList(whole: Extended): Said {
  const all = whole.grow.wishes()
  return { says: all.length ? all.map(({ id, title, missing, tasks, state, note }) => `${id}  ${quote(title)}: ${STATE[state]}. Missed ${count(missing.length, "time")} in ${count(tasks, "task")}.${note ? ` ${note}` : ""}`) : ["Nobody has missed anything yet."], data: { wishes: all } }
}

/** A person says it too. It is not made before it was missed often enough, or somebody has it made. */
export function growAdd(whole: Extended, what: string, by: Principal, kind: Missing["kind"] = "knowledge"): Done {
  person(by)
  const text = what.trim()
  if (text.length < 10) fail("this says too little", "Write a sentence about what is missing.")
  const { id } = whole.grow.missing({ attempt: 0, task: null, role: "planner", kind, what: text, instead: "", minutes: 0, afterStrangers: false }), wish = whole.grow.wishes().find(item => item.missing.includes(id))!
  return { ok: true, says: [`Noted as ${wish.id}. Have it made now with: daychain wishes:build ${wish.id}`], data: { wish } }
}

/** Costs money, inside the limit of the day. Takes as long as the models take. */
export async function growBuild(whole: Extended, id: Id | null, by: Principal): Promise<Done> {
  person(by)
  if (id !== null) wishOf(whole, id)
  const proposal = await whole.grow.work(id), wish = proposal ? wishOf(whole, proposal.wish) : id !== null ? wishOf(whole, id) : null
  if (!proposal) return { ok: false, says: [wish?.note || "There is nothing to make now."], data: { wish } }
  const isIn = wish?.state === "in", card = proposalCard(proposal, isIn)
  return { ok: true, says: [...card.says, isIn ? `It is in already, because it can reach nothing new and weakens nothing. Read it, then keep it or take it out: daychain wishes:settle ${proposal.wish}` : `It waits for your yes: daychain wishes:settle ${proposal.wish}`], data: { wish, proposal: { id: proposal.id, kind: proposal.kind, goesIn: proposal.goesIn, trial: proposal.trial, usd: proposal.usd }, card, seen: cardDigest(card) } }
}

/** One that was looked at and gets a no is not made again unless somebody asks for it. One that went in by itself is read here afterwards. */
export async function growSettle(whole: Extended, id: Id, agree: Agree, by: Principal): Promise<Done> {
  person(by)
  const { state: now, note } = wishOf(whole, id), isIn = now === "in" && note === UNREAD
  if (now !== "waiting" && !isIn) fail(`${id} does not wait for an answer`, "Look at the list again.")
  const proposal = proposalOf(whole, id), card: Card = proposalCard(proposal, isIn), answer = await agree(card)
  if (answer === null) return { ok: false, says: ["Nothing was changed."], data: { card, seen: cardDigest(card) } }
  const { state } = valueOf(await whole.grow.settle(proposal.id, answer, by))
  if (isIn) return { ok: answer, says: [answer ? "It stays in." : "It is out again."], data: { wish: wishOf(whole, id), state } }
  if (!answer) return { ok: false, says: ["It stays out."], data: { wish: wishOf(whole, id) } }
  return { ok: true, says: proposal.kind === "connector" ? ["Now look at one and choose what agents may do there:", ...(proposal.connectors.length ? proposal.connectors.map(name => `daychain connectors:add ${name}`) : ["daychain connectors:find"])] : [state === "ready" ? "It is in, and counts from the next session on." : "It is written. Something else waits for your yes too, so it does not count yet."], data: { wish: wishOf(whole, id), state, connectors: proposal.connectors } }
}

export async function growUndo(whole: Extended, id: Id, by: Principal): Promise<Done> {
  const { title } = wishOf(whole, id)
  valueOf(await whole.grow.undo(proposalOf(whole, id).id, person(by)))
  return { ok: true, says: [`What was made for ${quote(title)} is out again.`], data: { wish: wishOf(whole, id) } }
}

export async function growUsage(whole: Extended): Promise<Said> {
  const all = await whole.grow.usage()
  return { says: all.length ? all.map(({ part, by, offered, opened, helped }) => `${part}  added by ${by === "factory" ? "the factory" : "a person"}: offered ${count(offered, "time")}, opened ${opened}, in work that went in ${helped}.`) : ["This factory has no parts of its own yet."], data: { parts: all } }
}

/** Takes out what the factory made and nobody used. What a person added is only named. */
export async function growTidy(whole: Extended, by: Principal): Promise<Done> {
  person(by)
  const { out, proposed } = await whole.grow.tidy()
  return { ok: out.length > 0, says: [...out.map(part => `${part} is out, because nobody used it.`), ...proposed.map(part => `Nobody uses ${part}. Take it out with: daychain tool:remove ${part.replace(/^skills\//, "skill/")}`), ...(out.length + proposed.length ? [] : ["Everything is in use, or too new to say."])], data: { out, proposed } }
}
