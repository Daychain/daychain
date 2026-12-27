// Who has how much of a day's money for talking. Two purses: one for the colleagues, one for Quin. One person alone has all of it. With several, a
// member has a third, an outside agent a tenth, and a third is kept for owners, so that nobody can talk the others into silence.

import { TALK_LIMITS } from "../../../engine/src/talk/types"
import { hourIn } from "../notices/clock"
import type { Id, Millis } from "../protocol"
import { type Inside, isAtLeast } from "./inside"
import { partsOf } from "./shape"
import { QUIN, SHARES } from "./types"

/** So many answers of a model without a price fill a day. */
const UNPRICED = 200
type Spent = { person: Id; usd: number }

export type Money = ReturnType<typeof openMoney>
export function openMoney(inside: Inside) {
  const { t } = inside
  /** What answers that are being written may cost at most, so that several at once do not get the same money. */
  const running = new Map<Id, Spent & { project: Id }>()
  /** Midnight as the factory counts its days. On the two days when the clock changes it is an hour off. */
  function today(): Millis { const now = inside.now(), [hours, minutes] = hourIn(inside.factory().zone, now).split(":").map(Number); return now - (hours! * 60 + minutes!) * 60_000 - (now % 60_000) }

  /** What this one may still use of the purse. */
  function left(project: Id, person: Id, limit: number, spent: readonly Spent[]): number {
    const sum = (of: readonly Spent[]): number => of.reduce((all, { usd }) => all + usd, 0), isOwner = (key: Id): boolean => { const { program, person } = partsOf(key); return program === null && isAtLeast(inside.people.role(person, project), "owner") }
    const all = limit - sum(spent), people = inside.people.all().filter(({ id }) => inside.people.role(id, project) !== null), { program } = partsOf(person)
    if (program === null && people.length < 2 && !spent.some(one => partsOf(one.person).program !== null)) return all
    if (isOwner(person)) return all
    const mine = limit * (program === null ? SHARES.member : SHARES.program) - sum(spent.filter(one => one.person === person)), others = limit * (1 - SHARES.keptForOwners) - sum(spent.filter(one => !isOwner(one.person)))
    return Math.min(all, mine, others)
  }
  const ofColleagues = (project: Id, limit: number): Spent[] => t.all<{ person: Id; usd: number | null }>(`SELECT person, usd FROM talk_turn WHERE project = ? AND at >= ? AND who <> '${QUIN}' AND state IN ('answered', 'left')`, project, today()).map(({ person, usd }) => ({ person, usd: usd ?? limit / UNPRICED }))
  /** His answers in rooms are known by their turn, also when he had nothing to say. Those of `chats.send` are known by the message alone. */
  const ofQuin = (project: Id, limit: number): Spent[] => [
    ...t.all<{ person: Id; usd: number }>(`SELECT person, usd FROM talk_turn WHERE project = ?1 AND at >= ?2 AND who = '${QUIN}' AND usd IS NOT NULL
      UNION ALL SELECT ifnull(acts_for, ''), ifnull(cost, 0) FROM talk_message WHERE project = ?1 AND at >= ?2 AND author = 'agent:${QUIN}' AND answers IS NULL AND made_with IS NOT NULL`, project, today()).map(({ person, usd }) => ({ person, usd: usd || limit / UNPRICED })),
    ...[...running.values()].filter(one => one.project === project),
  ]
  return {
    /** Whether a colleague can still be asked. Otherwise Quin answers, from a purse of his own. */
    share: (project: Id, person: Id): boolean => { const limit = inside.rules(project).usdPerDay; return left(project, person, limit, ofColleagues(project, limit)) > 0 },
    /** What Quin's next answer to this person may cost. 0: it is used up, and the program answers from the record. */
    quin: (project: Id, person: Id): number => { const limit = inside.rules(project).usdForQuin, most = left(project, person, limit, ofQuin(project, limit)); return most < 0.005 ? 0 : Math.min(most, TALK_LIMITS.quinAnswerUsd) },
    /** Sets it aside until the answer is over. */
    holds(id: Id, project: Id, person: Id, usd: number): () => void { running.set(id, { project, person, usd }); return () => void running.delete(id) },
  }
}
