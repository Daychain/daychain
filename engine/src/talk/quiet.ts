// What stands in the record of commands: who did what, never what was said. Words stand in one place, where they can be removed.

import type { EngineAction } from "../contract"

export function withoutWords(action: EngineAction): object {
  switch (action?.kind) {
    case "turn.deliver": return { kind: action.kind, turn: action.turn, to: action.to, person: action.person?.id, items: Array.isArray(action.items) ? action.items.map(item => item?.id) : [] }
    case "work.hold": case "work.release": case "agent.message": return { kind: action.kind, attempt: action.attempt }
    default: return action
  }
}
