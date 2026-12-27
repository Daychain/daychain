// The talk of a goal in a factory that has no rooms yet: the messages of its tasks, a talk with the foreman that is found by
// its title, and a word to whoever is at work. This file goes when every factory has a room for each goal.

import { IconArrowRight, IconChevronDown, IconListCheck } from "@tabler/icons-react"
import { useMemo, useState } from "react"
import type { Id } from "@protocol"
import { useList } from "../calls"
import { useFactory } from "../here"
import { useOpen } from "../place"
import { useTabDraft } from "../remember"
import { goGoal } from "../rooms"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { StateMark } from "../ui/StateMark"
import { Writing } from "../ui/Writing"
import { formOf } from "../ask/classes"
import { Slash } from "../find/Slash"
import { TalkPane } from "../messages/TalkPane"
import { useTelling, WRITES } from "../messages/telling"
import { Asks, useAsked } from "./Asks"
import { draftOf } from "./toTalk"
import { Card, Message, Tried } from "./Message"
import { Outcome, Reading } from "./Reading"
import { atIt } from "./steps"
import { saidIn, writes, type Said } from "./said"
import { beginWith, talkOf } from "./title"
import { useDoing, useMoreUntil, type GoalNow } from "./use"
import type { GoalPicture } from "./words"

const PART = 200

export function Before({ project, read, now }: { project: Id; read: GoalPicture; now: GoalNow }) {
  const { goal, tasks } = read
  const [messages, moreMessages] = useList("messages.list", { project, limit: PART })
  const oldest = messages.data?.items.at(-1)?.at
  useMoreUntil(messages, moreMessages, oldest !== undefined && oldest <= goal.created)
  const [chats] = useList("chats.list", { project, limit: PART })
  const found = talkOf(chats.data?.items ?? [], goal.title)
  const [chat, moreChat] = useList("chats.get", found ? { chat: found.id, limit: PART } : null)
  useMoreUntil(chat, moreChat, false)
  const [checks] = useList("validations.list", { project, goal: goal.id, limit: PART })
  const [changes] = useList("changes.list", { project, limit: PART })
  const said = useMemo(
    () =>
      saidIn({
        read,
        messages: messages.data?.items ?? [],
        chat: chat.data?.items ?? [],
        checks: checks.data?.items ?? [],
        changes: changes.data?.items ?? [],
        nameOfAgent: (id) => now.agents.find((agent) => agent.id === id)?.name ?? id,
      }),
    [read, messages.data, chat.data, checks.data, changes.data, now.agents],
  )
  const asked = useAsked(project, read.questions, ({ about }) => about?.id === goal.id || tasks.some(({ id }) => id === about?.id))
  // The list to agree with stands in full on the page of the result. Here a line leads to it.
  const list = read.questions.find((question) => !question.answered && formOf(question) === "agree")
  return (
    <TalkPane
      place={`${project}/goal-talk/${goal.id}`}
      talk={goal.id}
      said={messages.is === "loading" ? NOTHING : said}
      row={(each) => <One said={each} project={project} read={read} now={now} />}
      above={
        <Reading got={messages} shape="talk" what="The talk" works="The result, the plan and the changes." until="What you type stays in the field." inside>
          {() => null}
        </Reading>
      }
      below={
        <>
          {list ? <ToAgree project={project} goal={goal.id} points={read.contract?.assertions.length ?? 0} /> : null}
          <Asks of={asked.filter((question) => formOf(question) !== "agree")} />
        </>
      }
      foot={(jump) => <Say project={project} read={read} now={now} chat={found?.id ?? null} busy={writes(chat.data?.items ?? [])} onSent={jump} tasks={tasks} />}
    />
  )
}
const NOTHING: readonly Said[] = []

function One({ said, project, read, now }: { said: Said; project: Id; read: GoalPicture; now: GoalNow }) {
  const factory = useFactory()
  const open = useOpen()
  if (said.is === "said") return <Message said={said} project={project} onTask={(id) => open(`goal-task:${id}`, { ws: project, beside: true })} agents={now.agents} names={now.names} />
  if (said.is === "tried") return <Tried project={project} check={said.check} last={said.last} read={read} now={now} />
  return (
    <Card
      lead={<Icon of={IconListCheck} />}
      title={`${said.points} points were agreed`}
      says="They say when it is done. Each is tried at the end."
      onOpen={() => goGoal(factory, project, read.goal.id)}
    />
  )
}

function ToAgree({ project, goal, points }: { project: Id; goal: Id; points: number }) {
  const factory = useFactory()
  return (
    <button type="button" className="goal-leads" onClick={() => goGoal(factory, project, goal)}>
      <StateMark of="waiting" />
      <span>
        <b>{points} points to agree with</b>
        <span>Change what is not right. Work starts when you agree.</span>
      </span>
      <Icon of={IconArrowRight} size={14} />
    </button>
  )
}

type SayProps = { project: Id; read: GoalPicture; now: GoalNow; tasks: GoalPicture["tasks"]; chat: Id | null; busy: boolean; onSent: () => void }

/**
 * The field to say something. It says who reads it, because not everybody does: the foreman reads and answers, and a
 * colleague hears it only while at work. A word for the whole team is not on the record yet.
 */
function Say({ project, read, now, tasks, chat, busy, onSent }: SayProps) {
  const { goal } = read
  const [text, setText] = useTabDraft(draftOf(project, goal.id))
  const [to, setTo] = useState<Id | null>(null)
  const message = useDoing("agents.message", project)
  const telling = useTelling(project, chat, busy)
  const working = tasks.flatMap((task) => {
    const agent = atIt(task, now.agents)
    return agent?.attempt != null ? [{ id: agent.id, name: agent.name, attempt: agent.attempt, task: task.title }] : []
  })
  const foreman = telling.drawn
  const one = working.find((agent) => agent.id === to) ?? (foreman ? undefined : working[0])
  if (!foreman && !(message.drawn && working.length)) return null

  const send = async () => {
    const body = text.trim()
    if (!body) return
    const sent = one ? (await message.send({ project, attempt: one.attempt, text: body }, { says: "your message" })).is === "done" : (await telling.send(body, beginWith(goal.title, body))) !== null
    if (sent) setText("")
    onSent()
  }
  const items = [
    ...(foreman ? [{ id: "foreman", label: "Quin", says: "Leads the work, and answers", checked: !one, onSelect: () => setTo(null) }] : []),
    ...(message.drawn ? working.map((agent) => ({ id: agent.id, label: agent.name, says: `At “${agent.task}”`, checked: one?.id === agent.id, onSelect: () => setTo(agent.id) })) : []),
  ]
  return (
    <>
      {telling.news}
      <Outcome of={message.now} says="your message" />
      <Writing
        asks={`Say something to ${one ? one.name : "Quin"}`}
        reader={one ? `${one.name} reads it before the next step.` : busy ? "Quin still writes." : "Quin reads it and answers."}
        value={text}
        onChange={setText}
        finds={Slash}
        onSend={() => void send()}
        off={(one ? message.off : telling.off) ?? (!one && busy ? WRITES : undefined)}
        sending={telling.busy || message.busy}
        act={
          <>
            {one ? null : telling.stop}
            {items.length > 1 ? (
              <MenuButton label="Who reads it" items={items} className="button button-ghost">
                {one ? one.name : "Quin"}
                <Icon of={IconChevronDown} size={14} />
              </MenuButton>
            ) : null}
          </>
        }
      />
    </>
  )
}
