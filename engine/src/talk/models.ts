// Which model speaks for a colleague, and whether there is money for it today. Talking is a part of the day's limit, never on top of it.

import type { Crew, Id, ModelPick, Profile } from "../contract"
import type { Flow, Store } from "../core"
import { modelKey } from "../route/router"
import type { Sessions } from "../run/sessions"
import { LEAD_SEAT, QUIN, roleOf } from "./names"
import { TALK_RULES } from "./types"

const UNPRICED = { answers: 200, ms: 3_600_000 }
/** The part of the money for talking that colleagues may use among themselves. */
const BETWEEN = 0.4

export type Models = ReturnType<typeof createModels>

export function createModels({ store, flow, profile, crew, sessions }: { store: Store; flow: Flow; profile: Profile; crew: Crew | null; sessions: Pick<Sessions, "blocked" | "heldBy"> }) {
  const rules = crew?.talk ?? TALK_RULES

  /** The model of her seat first, then the others of her role. The factory can name one for everybody. */
  function ladder(seat: Id): ModelPick[] {
    const at = seat === QUIN ? LEAD_SEAT : seat, own = store.attemptsBy(at, 1)[0]?.pick, all = [...(rules.model ? [rules.model] : []), ...(own ? [own] : []), ...profile.roles[roleOf(at)!]]
    return all.filter((pick, index) => all.findIndex(other => modelKey(other) === modelKey(pick)) === index)
  }
  function payable(pick: ModelPick, between = false): boolean {
    const held = sessions.heldBy(pick), used = store.talkToday(), share = between ? BETWEEN : 1
    if (held === "nothing") return true
    if (held === "minutes") return used.unpriced.answers < UNPRICED.answers * share && used.unpriced.ms < UNPRICED.ms * share
    return used.usd < rules.usdPerDay && (!between || used.between < rules.usdPerDay * BETWEEN) && store.spentToday() < flow.capUsd()
  }

  return {
    rules, payable,
    /** Those that answer now, whether or not there is money for them. */
    usable: (seat: Id): ModelPick[] => ladder(seat).filter(pick => sessions.blocked(pick) === null),
    /** Whether this one can be asked now, by itself. */
    ready: (pick: ModelPick, between = false): boolean => sessions.blocked(pick) === null && payable(pick, between),
  }
}
