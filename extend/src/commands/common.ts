// What all command functions share. Each one gives back what it says to people and the
// same as data. One that changes something shows one card first and does nothing before
// the yes. So the command, the app and the interface for outside agents ask the same.

import { same, textOf, valueDigest } from "../../../factory/src/files"
import type { Approval } from "../../../factory/src/contract"
import { prefixOf } from "../../../factory/src/site"
import type { Said } from "../../../vault/src/commands"
import type { Ask, Card, Change, Digest, Extended, Principal, Problem, Result, Where } from "../../contract"
import { imagine, openTree } from "../../plugins/tree"
import { protections } from "../../../factory/src/guard"

export type { Said }
/** Shows the card. True: yes. False: no. Null: nobody has answered yet, so nothing is settled either. `change` is what it would do to the files, when it is about files. */
export type Agree = (card: Card, change?: Change) => Promise<boolean | null>
/** `ok` is false when nothing was done, and `says` then has the reason or the next step. */
export type Done = Said & { ok: boolean }

/** Something is wrong with what was asked for. `problems` has it line by line. */
export class CommandFault extends Error {
  readonly problems: Problem[]
  constructor(problems: Problem[]) { super(problems.map(({ file, line, what, fix }) => `${file ? `${file}${line ? ` line ${line}` : ""}: ` : ""}${what}. ${fix}`).join("\n")); this.name = "CommandFault"; this.problems = problems }
}
export const fail = (what: string, fix: string): never => { throw new CommandFault([{ level: "error", file: null, line: null, what, fix, spec: null }]) }
export const valueOf = <T>(result: Result<T>): T => { if (!result.ok) throw new CommandFault(result.problems); return result.value }
export const person = (by: Principal): `person:${string}` => (/^person:./.test(by) ? by as `person:${string}` : fail("only a person can do this", "Do it in the app or in a terminal, as the owner."))

/** Over the whole card. Whoever shows it now and gets the answer later compares it, so that a yes is for exactly what was seen. */
export const cardDigest = (card: Card): Digest => valueDigest(card)
/** For a way in that shows first and is asked again with the yes: it agrees only to the card of before. */
export const seen = (digest: string): Agree => async card => (cardDigest(card) === digest ? true : null)

/** What the owner would be asked because of this change. Tried out in memory. */
export async function asksOf(where: Where, change: Change): Promise<Ask[]> {
  const opened = await openTree(where)
  if (!opened.ok) throw new CommandFault(opened.problems)
  const prefix = prefixOf(where.tree, opened.reading.site)
  const texts = Object.fromEntries(change.files.map(({ path, content }) => [path.slice(prefix.length), content === null || typeof content === "string" ? content : textOf(content)]))
  return valueOf(imagine(opened.reading, where, texts, change.says)).asks
}

const keysOf = (asks: readonly Ask[]): string[] => asks.map(({ key, project, after }) => JSON.stringify([key, project, after])).sort()
const label = ({ key, project }: Ask): string => `${protections[key].label}${project ? `, in ${project}` : ""}`

/** Shows a change on one card, with everything it would ask. After the yes it is written, and approved when nothing else waits. */
export async function takeIn(whole: Extended, change: Change, card: Pick<Card, "title"> & Partial<Card> & { /** What is said when it is done and counts. */ done?: string[] }, agree: Agree, by: Principal, via: Approval["via"]): Promise<Done> {
  if (!change.files.length) return { ok: false, says: ["This changes nothing."], data: { changed: [] } }
  const asks = await asksOf(whole.where, change)
  const full: Card = {
    title: card.title, says: [...(card.says ?? change.says), "You can take it back later."], needs: "owner",
    shows: [...(card.shows ?? []), ...asks.map(ask => ({ label: label(ask), text: ask.says.join("\n"), strange: false }))],
    mind: [...new Set([...(card.mind ?? []), ...asks.map(ask => protections[ask.key].risk)])],
    answers: card.answers ?? [{ key: "yes", label: "Change it" }, { key: "no", label: "Leave it as it is" }],
  }
  const answer = await agree(full, change), files = change.files.map(({ path }) => path)
  if (!answer) return { ok: false, says: ["Nothing was changed."], data: { changed: [], card: full, seen: cardDigest(full), asks: asks.length } }
  // Whoever only looks may be a program. What makes a protection weaker, or reaches further, is a person's yes.
  if (asks.length) person(by)
  let now = valueOf(await whole.apply(change))
  const others = now.toApprove !== null && !same(keysOf(now.asks), keysOf(asks))
  // Only what stood on the card. When something else waits as well, that needs an answer of its own.
  if (now.toApprove && !others) now = valueOf(await whole.approve({ digest: now.toApprove, by, via }))
  return {
    ok: true, data: { changed: files, state: now.state, inForce: now.state === "ready" },
    says: others ? [...change.says, "It is written, and does not count yet: other changes wait for your yes too. See them with: daychain trust"] : now.state !== "ready" ? [...change.says, "It is written, and does not count yet."] : card.done ?? [...change.says, "It counts from the next session on."],
  }
}
