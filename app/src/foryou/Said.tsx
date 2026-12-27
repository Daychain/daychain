// What you said: every wish, what you wrote to the team, what you reported and your remarks on changes, each with what
// became of it.

import { IconMessage } from "@tabler/icons-react"
import type { Input, Item } from "../calls"
import { useMany } from "../home/many"
import { markOf, saysOf, type Work as Piece } from "../home/order"
import { showFactory } from "../ui"
import { Icon } from "../ui/Icon"
import { StateMark } from "../ui/StateMark"
import { openGoal } from "../wish/open"
import { readBackTo, useLists, useListsSoon } from "./lists"
import { askAll, PART, sourcesOf, useWork, type Spot } from "./read"
import { Timeline, type Line, type PartProps } from "./Timeline"
import { endOf, isMine, isOver, joined, lineOf, remarkIs, REPORTED, reportIs } from "./words"

type Remark = Item<"comments.list">
/** Remarks belong to a change, and no list has those of one person. The newest changes are looked through in one call. */
const CHANGES = 80
const stepsFor = ({ project, me }: Spot): Input<"calls.read"> => ({
  steps: [
    { as: "changes", call: "changes.list", input: { project: project.id, limit: CHANGES }, keep: ["id", "title"] },
    { as: "remarks", call: "comments.list", each: "changes.items", input: { project: project.id, change: { $: "each.id" }, limit: PART }, where: [{ field: "by.id", is: "=", value: me.id }] },
  ],
})
/** What the steps gave. Their answers come without a form, so each thing is looked at before it is taken. */
function remarksIn(results: readonly { as: string; data: unknown }[]): { remarks: Remark[]; titles: Map<string, string> } {
  const of = (as: string): unknown => results.find((each) => each.as === as)?.data
  const items = (page: unknown): unknown[] => (Array.isArray((page as { items?: unknown } | null)?.items) ? (page as { items: unknown[] }).items : [])
  const pages = of("remarks")
  const isRemark = (each: unknown): each is Remark => typeof (each as Remark | null)?.body === "string" && typeof (each as Remark).at === "number"
  return {
    remarks: (Array.isArray(pages) ? pages : []).flatMap(items).filter(isRemark),
    titles: new Map(items(of("changes")).map((each) => [(each as { id: string }).id, String((each as { title?: unknown }).title ?? "")])),
  }
}

export function Said({ spots, sources, find }: PartProps) {
  const work = useWork(spots)
  const goals = useLists("goals.list", askAll(spots, { limit: PART }))
  const messages = useLists(
    "messages.list",
    spots.map(({ factory, project, me }) => ({ factory, input: { project: project.id, from: me.id, limit: PART } })),
  )
  const reported = useListsSoon("signals.list", askAll(spots, { mine: true, limit: PART }))
  const better = useListsSoon("improvements.list", askAll(spots, { mine: true, limit: PART }))
  const looked = useMany("calls.read", spots.map((spot) => ({ factory: spot.factory, input: stepsFor(spot) })))

  const lines = spots.flatMap((spot, i): Line[] => {
    const { factory, project, me, place } = spot
    const { tasks, agents, taskOf, goalOf } = work[i]!
    const key = (id: string): string => `${factory.id}/${project.id}/${id}`
    const wishes = (goals.lists[i]?.data?.items ?? []).filter((goal) => isMine(goal.by, me)).map((goal): Line => {
      const piece: Piece = { factory, project, goal, tasks: tasks.filter((task) => task.goal === goal.id), agents, picture: null }
      const rest = joined("Wish", isOver(goal) ? endOf(goal) : saysOf(piece).replace(/\.$/, ""), place)
      return { key: key(`goal/${goal.id}`), at: goal.created, lead: <StateMark of={markOf(piece)} />, title: goal.title, says: rest, text: `${goal.text}\n${rest}`, onOpen: () => openGoal(factory, project.id, goal.id) }
    })
    const said = (messages.lists[i]?.data?.items ?? []).filter((each) => isMine(each.from, me)).map((message): Line => {
      const task = taskOf(message.thread)
      const goal = goalOf(task ? { kind: "task", id: task.id } : null)
      const to = message.to.map((id) => agents.find((agent) => agent.id === id)?.name ?? id).join(", ")
      const rest = joined(to ? `Message to ${to}` : "Message to the team", task && `About “${task.title}”`, place)
      return { key: key(`message/${message.id}`), at: message.at, lead: <Icon of={IconMessage} size={14} />, title: lineOf(message.body), says: rest, text: `${message.body}\n${rest}`, onOpen: goal ? () => openGoal(factory, project.id, goal.id) : undefined }
    })
    const { remarks, titles } = remarksIn(looked[i]?.data?.results ?? [])
    const notes = remarks.map((remark): Line => {
      const { state, says } = remarkIs(remark)
      const title = titles.get(remark.change)
      const rest = joined(title ? `Note on “${title}”` : "Note on a change", says, place)
      const open = (): void => {
        showFactory(factory.id)
        factory.bench.open(`review:${remark.change}`, { ws: project.id })
      }
      return { key: key(`remark/${remark.id}`), at: remark.at, lead: <StateMark of={state} />, title: lineOf(remark.body), says: rest, text: `${remark.body}\n${rest}`, onOpen: open }
    })
    const reports = (reported.lists[i]?.data?.items ?? []).map((report): Line => {
      const { state, says } = reportIs(better.lists[i]?.data?.items.find(({ id }) => id === report.improvement))
      const rest = joined(REPORTED[report.kind], says, place)
      return { key: key(`report/${report.id}`), at: report.first, lead: <StateMark of={state} />, title: lineOf(report.title), says: rest, text: `${report.text}\n${rest}` }
    })
    return [...wishes, ...said, ...notes, ...reports]
  })
  const back = Math.max(
    readBackTo(goals.lists, ({ created }) => created),
    readBackTo(messages.lists, ({ at }) => at),
    readBackTo(reported.lists, ({ first }) => first),
  )
  return (
    <>
      <Timeline
        label="What you said"
        lines={lines}
        sources={[...sources, ...sourcesOf(spots, goals.lists), ...sourcesOf(spots, messages.lists), ...sourcesOf(spots, looked), ...(reported.lists.length ? sourcesOf(spots, reported.lists) : [])]}
        back={back}
        more={[...goals.lists, ...messages.lists, ...reported.lists].some(({ data }) => data?.more)}
        onMore={() => (goals.more(), messages.more(), reported.more())}
        find={find}
        empty={{ title: "You have not said anything yet", says: "Every wish, every message to the team, everything you reported and every note on a change stands here, with what became of it." }}
        cannot="This factory does not tell what you said."
      />
      {lines.length ? <p className="foryou-note">Every wish, message, report and note of yours. Nothing disappears without a word: it is done, on its way, or put aside.</p> : null}
    </>
  )
}
