// What a person can do with one improvement, or with several. The list, its menus and the page of one use the same.

import { useCallback, useMemo, useRef, useState } from "react"
import { offWhileAway, useCalls, useCan, type Can, type ChangeName, type Input, type Output, type Problem, type Said } from "../calls"
import { useName } from "../ask/name"
import { useFactory } from "../here"
import { goGoal } from "../rooms"
import { useOpen } from "../place"
import { say } from "../ui"
import type { MenuItem } from "../ui/Menu"
import { useAgain, useSaid } from "./read"
import type { Improvement } from "./words"

/** What needs a line of words first. The window for it is `Reason`. */
export type Reasoned = "aside" | "back" | "repaired" | "open"
export type Asked = { does: Reasoned; one: Improvement }

const drawn = (can: Can): boolean => can === "yes" || can === "away"

export function useDeeds(project: string, titleOf?: (id: string) => string | undefined) {
  const calls = useCalls()
  const factory = useFactory()
  const open = useOpen()
  const again = useAgain(project)
  const said = useSaid(titleOf)
  const name = useName()
  const start = useCan("improvements.start", project)
  const place = useCan("improvements.place", project)
  const edit = useCan("improvements.edit", project)
  const later = useCan("improvements.later", project)
  const decline = useCan("improvements.decline", project)
  const bring = useCan("improvements.open", project)
  const repaired = useCan("improvements.repaired", project)
  const join = useCan("improvements.join", project)
  const unjoin = useCan("improvements.unjoin", project)
  const sort = useCan("improvements.sort", project)
  const can = useMemo(
    () => ({ start: drawn(start), place: drawn(place), edit: drawn(edit), later: drawn(later), decline: drawn(decline), bring: drawn(bring), repaired: drawn(repaired), join: drawn(join), unjoin: drawn(unjoin), sort: drawn(sort) }),
    [start, place, edit, later, decline, bring, repaired, join, unjoin, sort],
  )
  const [busy, setBusy] = useState<ChangeName | null>(null)
  const [why, setWhy] = useState<Said | null>(null)
  const [asked, setAsked] = useState<Asked | null>(null)
  const going = useRef(false)

  /** Does one thing, once. The answer is there when it was done. `quiet`: whoever asked says himself why it was not. */
  const run = useCallback(
    async <N extends ChangeName>(call: N, input: Input<N>, { says, seen, quiet = false }: { says: string; seen?: string; quiet?: boolean }): Promise<{ data: Output<N> } | { no: Problem } | null> => {
      if (going.current) return null
      going.current = true
      setBusy(call)
      setWhy(null)
      let heard = await calls.change(call, input, { says, ...(seen === undefined ? {} : { if: seen }) })
      if (heard.got === "unsure") heard = await heard.end
      const end = heard.got === "ask" ? await heard.end : heard
      going.current = false
      setBusy(null)
      again("improvements", "issues")
      if (end.got === "data") return { data: end.data }
      const no = (end as { why: Problem }).why
      if (!quiet) {
        const words = said(no)
        setWhy(words)
        say(`${words.what} ${words.now}`.trim())
      }
      return { no }
    },
    [calls, again, said],
  )
  const one = ({ id }: Pick<Improvement, "id">) => ({ project, improvement: id })

  return {
    can,
    busy,
    why,
    /** Why nothing can be pressed now. */
    off: start === "away" || edit === "away" || decline === "away" ? offWhileAway(name) : undefined,
    asked,
    ask: (does: Reasoned, of: Improvement) => setAsked({ does, one: of }),
    unask: () => setAsked(null),
    run,
    see: (of: Pick<Improvement, "id">) => open(`improvement:${of.id}`, { ws: project, beside: true }),
    goal: (goal: string) => goGoal(factory, project, goal),
    /** A yes counts for the words that were read, so what they were goes along. */
    start: async (of: Improvement) => {
      const end = await run("improvements.start", one(of), { says: "your wish to begin", seen: of.version })
      if (!end || "no" in end) return false
      again("goals")
      say("Quin makes a goal of it. You see it in Work.")
      return true
    },
    first: async (of: Improvement, first = true) => {
      const end = await run("improvements.place", { ...one(of), first }, { says: "the new order" })
      if (end && "data" in end) say(first ? "First in line" : "It stands where the reasons put it")
    },
    understood: async (of: Improvement) => {
      const end = await run("improvements.edit", { ...one(of), understood: true }, { says: "that you looked at it" })
      if (end && "data" in end) say(end.data.state === "ready" ? `Understood. It stands at place ${end.data.place} of what comes next.` : "Understood")
    },
    later: async (of: Improvement) => {
      const end = await run("improvements.later", one(of), { says: "your answer" })
      if (end && "data" in end) say("Not now. It rests for a week.")
    },
    unjoin: async (part: string) => {
      const end = await run("improvements.unjoin", { project, improvement: part }, { says: "that they are two" })
      if (end && "data" in end) say("It stands for itself again")
    },
  }
}
export type Deeds = ReturnType<typeof useDeeds>

/** What the menu of one of them offers. Only what is possible for how it is now, and for who asks. */
export function menuOf(of: Improvement, deeds: Deeds, { onPick, onLike, onWords }: { onPick?: () => void; onLike?: () => void; onWords?: () => void }): MenuItem[] {
  const { can, off } = deeds
  const disabled = off !== undefined
  const waits = of.state === "ready" || of.state === "new"
  const items: (MenuItem | false | null | undefined)[] = [
    of.state === "working" && of.goal !== null && { id: "work", label: "See the work", onSelect: () => deeds.goal(of.goal!) },
    waits && can.start && of.about === "product" && { id: "start", label: "Start it now", says: "Quin makes a goal of it.", disabled, onSelect: () => void deeds.start(of) },
    of.state === "new" && can.edit && { id: "seen", label: "I looked at it", says: "It is in the order from then on.", disabled, onSelect: () => void deeds.understood(of) },
    waits && can.place && { id: "first", label: of.pinned ? "Give it back to the order" : "First in line", disabled, onSelect: () => void deeds.first(of, !of.pinned) },
    (of.state === "watching" || of.state === "better") && can.bring && { id: "back", label: "It came back…", disabled, onSelect: () => deeds.ask("back", of) },
    (of.state === "declined" || of.state === "quiet") && can.bring && { id: "open", label: "Take it up again…", disabled, onSelect: () => deeds.ask("open", of) },
    (waits || of.state === "quiet") && can.repaired && { id: "repaired", label: "It is repaired already…", disabled, onSelect: () => deeds.ask("repaired", of) },
    of.state !== "declined" && of.state !== "working" && can.decline && { id: "aside", label: "Put it aside…", disabled, onSelect: () => deeds.ask("aside", of) },
    onWords && can.edit && of.state !== "joined" && { id: "words", label: "Change the words…", disabled, onSelect: onWords },
    onLike && { id: "like", label: "Show what is like it", divided: true, onSelect: onLike },
    onPick && { id: "pick", label: "Select it", onSelect: onPick },
  ]
  return items.filter((item): item is MenuItem => !!item)
}
