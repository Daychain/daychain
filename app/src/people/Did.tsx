// What one outside agent did, from the record of the factory: today first, and further back on demand.

import { useState } from "react"
import { useList, useRead } from "../calls"
import { dayKey, useNow } from "../format"
import { Wrong } from "../start/Shape"
import { Button, Buttons } from "../ui/Button"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { didOf, howOf, projectOf, quoteOf, whatCame, type Entry } from "./record"
import type { Program } from "./allowed"
import { Unread } from "./Unread"
import { PAGE, useWhole } from "./whole"

const PART = 25

export function Did({ program, owner }: { program: Program; owner: boolean }) {
  const today = dayKey(useNow())
  const [back, setBack] = useState(false)
  const input = { by: program.id, limit: PART }
  const [list, readMore] = useList("records.list", owner ? (back ? input : { ...input, from: today }) : null)
  const { calls, goals } = program.usedToday
  const title = back ? "What it did" : "What it did today"
  if (!owner)
    return (
      <Section title={title}>
        <p className="people-says">{calls ? `It asked the factory ${calls === 1 ? "once" : `${calls} times`} today${goals ? ` and started ${goals === 1 ? "one goal" : `${goals} goals`}` : ""}.` : "It has not come today."} What exactly it did stands in the record, which owners can read.</p>
      </Section>
    )
  const all = list.data?.items ?? []
  return (
    <Section title={title}>
      {list.is === "loading" ? (
        <Loading shape="list" what="what it did" />
      ) : list.is === "failed" ? (
        <Unread title="What it did could not be read" why={list.why} holds="It is all written down, and what it may do stays the same." />
      ) : all.length ? (
        <RowList label={title}>
          {all.map((entry, i) => (
            <Line key={`${entry.at}/${i}`} entry={entry} />
          ))}
        </RowList>
      ) : (
        <p className="people-says">{back ? "It has not changed anything yet." : calls ? "It only looked at things today, and changed nothing." : "It has not come today."}</p>
      )}
      {list.is === "old" ? <Wrong what="This is from before." now="The factory does not answer at the moment." /> : null}
      <Buttons>
        {back ? list.data?.more ? <Button onPress={readMore}>Show more</Button> : null : <Button onPress={() => setBack(true)}>Show earlier days too</Button>}
      </Buttons>
    </Section>
  )
}

function Line({ entry }: { entry: Entry }) {
  const projects = useRead("factory.status", {}).data?.projects ?? []
  const asks = useWhole("asks.list", entry.ask ? { ...PAGE, state: "all" } : null)
  const ask = asks.data?.items.find(({ id }) => id === entry.ask) ?? null
  const said = didOf(entry.operation, howOf(entry, ask))
  const form = useRead("operations.get", said ? null : { name: entry.operation })
  const project = projectOf(entry, projects)
  // Only goals are known by a title here. For everything else the entry has the words, or the line stays short.
  const wanted = entry.ok && entry.operation !== "goals.create" && /^G\d+$/.test(entry.target ?? "") ? project : null
  const goal = useWhole("goals.list", wanted ? { ...PAGE, project: wanted } : null).data?.items.find(({ id }) => id === entry.target)?.title
  const words = entry.ok ? (goal ?? quoteOf(entry.detail, "title") ?? quoteOf(entry.detail, "text")) : null
  const where = projects.length > 1 ? projects.find(({ id }) => id === project)?.name : undefined
  const { mark, says } = whatCame(entry, ask, words)
  return <Row lead={<StateMark of={mark} />} title={said ?? form.data?.does.replace(/\.$/, "") ?? "Changed something"} says={[says, where ? `In ${where}` : ""].filter(Boolean).join(". ") || undefined} end={<When at={entry.at} />} />
}
