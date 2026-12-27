// What the factories told you. What stood in front of you for a moment counts as seen, at the factory too.

import { useEffect, useMemo, useRef } from "react"
import { isAbout } from "../ask/given"
import type { Waiting } from "../ask/waiting"
import { callsOf, type Item } from "../calls"
import type { Factory } from "../factory"
import { usePlace } from "../place"
import { goPage } from "../rooms"
import { showFactory } from "../ui"
import { StateMark } from "../ui/StateMark"
import { openGoal } from "../wish/open"
import type { State } from "../states"
import { readBackTo, useLists, type Lists } from "./lists"
import type { Part } from "./part"
import { PART, type Spot } from "./read"
import { Timeline, type Line, type PartProps } from "./Timeline"
import { joined } from "./words"

type Notice = Item<"notices.list">
export const useNotices = (here: readonly Factory[]): Lists<"notices.list"> => useLists("notices.list", useMemo(() => here.map((factory) => ({ factory, input: { limit: PART } })), [here]))
export const unseen = ({ lists }: Lists<"notices.list">): number => lists.reduce((sum, { data }) => sum + (data?.items.filter(({ read }) => !read).length ?? 0), 0)

const MARK: Record<string, State> = { goal: "done", trouble: "stuck", change: "in_review" }
const SEEN_MS = 2_500

/**
 * Whether what a notice told of still waits. Null when it tells of something else, or when nobody knows.
 */
function stillWaits({ about, project }: Notice, factory: Factory, { things, unknown }: Waiting): boolean | null {
  if (about.kind !== "question" && about.kind !== "limit") return null
  const found = things.some((thing) => {
    if (thing.factory !== factory || thing.kind !== "question" || thing.question.project !== project) return false
    return about.kind === "limit" ? thing.question.kind === "limit" : isAbout(thing.question, about.id)
  })
  return found || (unknown.some((each) => each.factory === factory) ? null : false)
}

type Props = PartProps & { here: readonly Factory[]; notices: Lists<"notices.list">; waiting: Waiting; onPart: (part: Part) => void }
export function ToYou({ here, spots, sources, find, notices, waiting, onPart }: Props) {
  const { active } = usePlace()
  // They stay marked as new for as long as you are here, also after the factory was told.
  const fresh = useRef(new Set<string>())
  const keyOf = (factory: Factory, { id }: Notice): string => `${factory.id}/${id}`
  const open: string[] = []
  here.forEach((factory, i) => {
    for (const notice of notices.lists[i]?.data?.items ?? []) if (!notice.read) (open.push(keyOf(factory, notice)), fresh.current.add(keyOf(factory, notice)))
  })
  const unread = open.join(" ")
  useEffect(() => {
    if (!active || !unread) return
    const timer = setTimeout(() => {
      if (document.visibilityState === "hidden" || !document.hasFocus()) return
      for (const factory of here) {
        const its = unread.split(" ").filter((key) => key.startsWith(`${factory.id}/`))
        // One that cannot be told is no trouble for anybody: it stays new, and the next visit tells it.
        if (its.length) void callsOf(factory).change("notices.read", { notices: its.map((key) => key.slice(factory.id.length + 1)).slice(0, PART) })
      }
    }, SEEN_MS)
    return () => clearTimeout(timer)
  }, [active, unread, here])

  const lines = here.flatMap((factory, i) =>
    (notices.lists[i]?.data?.items ?? []).map((notice): Line => {
      const spot = spots.find((each) => each.factory === factory && each.project.id === notice.project)
      const waits = stillWaits(notice, factory, waiting)
      const says = joined(waits === false && "It does not wait any more", spot?.place)
      return {
        key: keyOf(factory, notice),
        at: notice.at,
        // A mark that says "waits for you" beside something that was answered would send you there for nothing.
        lead: <StateMark of={waits ? "waiting" : waits === false ? "done" : (MARK[notice.about.kind] ?? "read")} />,
        title: notice.says,
        says,
        text: says,
        fresh: fresh.current.has(keyOf(factory, notice)),
        onOpen: leads(notice, factory, spot, () => onPart(waits === false ? "answered" : "waits")),
      }
    }),
  )
  return (
    <Timeline
      label="What was said to you"
      lines={lines}
      sources={[...sources, ...here.map((factory, i) => ({ factory, name: spots.find((each) => each.factory === factory)?.name ?? factory.seat.get().name, got: notices.lists[i]! }))]}
      back={readBackTo(notices.lists, ({ at }) => at)}
      more={notices.lists.some(({ data }) => data?.more)}
      onMore={notices.more}
      find={find}
      empty={{ title: "Nothing was said to you yet", says: "When a goal is done, a question waits or something does not go well, the factory tells you, and it stays here." }}
      cannot="This factory does not keep what it told you."
    />
  )
}

/** Where a notice leads. What this app has no page for stays a sentence. */
function leads({ about, project }: Notice, factory: Factory, spot: Spot | undefined, onAsked: () => void): (() => void) | undefined {
  if (about.kind === "question" || about.kind === "limit" || about.kind === "ask") return onAsked
  if (about.kind === "trouble") return () => goPage(factory, "home")
  if (!project || !spot) return undefined
  if (about.kind === "goal") return () => openGoal(factory, project, about.id)
  if (about.kind !== "change" && about.kind !== "task") return undefined
  return () => {
    showFactory(factory.id)
    factory.bench.open(`review:${about.id}`, { ws: project })
  }
}
