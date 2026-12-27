// Agreeing with a list that a person changed, in one go: the list goes in with the person's own words, and the yes is to
// exactly that list. A factory that cannot take a changed list yet gets a note, and the list is written again (Agree.tsx).

import type { Id } from "@protocol"
import type { Point } from "../ask/points"
import { useName } from "../ask/name"
import { wordsOf, type Ask, type Said } from "../calls"
import { useDoingSoon } from "../change/soon"
import type { Written } from "./read"

type Whole = Parameters<ReturnType<typeof useDoingSoon<"contracts.propose">>["send"]>[0]["assertions"]

/** The most the service takes for one line. */
export const LINE_MOST = 300

/** The list as the person left it. A point in own words is right when it is so, word for word, until somebody writes down how it is tried. */
export function listOf(assertions: Written["assertions"], points: readonly Point[]): Whole {
  const often = assertions.map(({ surface }) => surface).sort((a, b) => assertions.filter((each) => each.surface === b).length - assertions.filter((each) => each.surface === a).length)[0] ?? "web"
  let own = 0
  return points.flatMap(({ key, text }) => {
    const title = text.replace(/\s+/g, " ").trim()
    if (!title) return []
    const line = assertions.find(({ id }) => id === key)
    if (!line) return [{ id: `OWN-${++own}`, title, behaviour: title, surface: often, requires: [] }]
    const { id, behaviour, surface = often, requires = [] } = line
    return [{ id, title, behaviour: title === line.title ? behaviour : title, surface, requires }]
  })
}

type Direct = {
  /** This factory takes a changed list, and this person may agree with one. */
  drawn: boolean
  busy: boolean
  news: Said | null
  asks: Ask | null
  /** Writes the list as the person left it, and gives the mark of what stands there then. Null: nothing was written. */
  propose: (assertions: Whole) => Promise<string | null>
  /** The yes to exactly the list with this mark. */
  agree: (digest: string) => Promise<boolean>
}

export function useDirect(project: Id, goal: Id, list: Written): Direct {
  const name = useName()
  const propose = useDoingSoon("contracts.propose", project)
  const agree = useDoingSoon("contracts.agree", project)
  const last = [agree.now, propose.now].find(({ is }) => is !== "idle" && is !== "done")
  return {
    drawn: propose.drawn && agree.drawn && list.assertions.every(({ surface }) => surface !== undefined),
    busy: propose.busy || agree.busy,
    news: last?.is === "no" || last?.is === "lost" ? wordsOf(last.why, name) : last?.is === "unsure" ? { what: "We do not know yet if it arrived.", now: "We ask the factory, and do not send it twice." } : null,
    asks: last?.is === "asks" ? last.ask : null,
    async propose(assertions) {
      // With the mark of what was read: when somebody else changed it first, nothing is written over theirs.
      const made = await propose.send({ project, goal, assertions }, { says: "your list", if: list.digest })
      return made.is === "done" ? made.data.digest : null
    },
    async agree(digest) {
      return (await agree.send({ project, goal, seen: digest }, { says: "your answer" })).is === "done"
    },
  }
}
