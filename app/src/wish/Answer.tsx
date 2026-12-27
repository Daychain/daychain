// What the foreman says to a question that was asked in the field for a wish. It stands above the field until it is put away.
// What an agent writes is text. Only what the service itself says that it wants to do gets a button.

import { IconX } from "@tabler/icons-react"
import type { Id } from "@protocol"
import { useName } from "../ask/name"
import { Proposal } from "../ask/Proposal"
import { useRead, wordsOf } from "../calls"
import type { Goal, Place } from "../home/order"
import { Button, Buttons, IconButton } from "../ui/Button"
import { AgentFace } from "../ui/Faces"
import { Markdown } from "../ui/Markdown"
import { StateMark } from "../ui/StateMark"
import { openGoal } from "./open"

/** `words` is what was asked, `reply` the message that answers it. */
export type Talk = { chat: Id; project: Id; reply: Id; words: string; at: number }
export const isTalk = (value: unknown): value is Talk | null => value === null || (!!value && typeof value === "object" && ["chat", "project", "reply", "words"].every((field) => typeof (value as Record<string, unknown>)[field] === "string"))

const none = (): boolean => false

type Props = {
  talk: Talk
  place: Place
  /** It was meant as a wish after all. */
  onGoal: (words: string) => void
  onClose: () => void
}

export function Answer({ talk, place, onGoal, onClose }: Props) {
  const name = useName()
  const said = useRead("chats.get", { chat: talk.chat, limit: 200 })
  const reply = said.data?.items.find(({ id }) => id === talk.reply) ?? null
  // The foreman makes a goal of it by himself when it was a wish. The record says so, and not his words.
  const made = !!reply?.steps.some(({ tool, done, error }) => tool === "goals.create" && done && !error)
  const newest = useRead("goals.list", made ? { project: talk.project, limit: 10 } : null)
  const goals = made && reply ? (newest.data?.items ?? []).filter(({ created }) => created >= reply.at) : []
  const writes = !reply ? said.is === "loading" : reply.state === "streaming"
  const failed = reply?.state === "failed" || said.is === "failed"

  return (
    <section className="wish-answer" aria-label="What Quin says">
      <header>
        <AgentFace id="foreman-1" name="Quin" state={writes ? "working" : "idle"} quiet />
        <p>
          <b>Quin</b>
          <span>You wrote: “{talk.words}”</span>
        </p>
        <IconButton icon={IconX} label="Put the answer away" onPress={onClose} />
      </header>
      <div className="wish-answer-words" role="status" aria-busy={writes || undefined}>
        {failed ? (
          <p className="wish-line">
            <StateMark of="stuck" quiet />
            <span>{said.is === "failed" ? wordsOf(said.why, name).what : "Quin could not answer. Your question is kept in the talk."}</span>
          </p>
        ) : reply?.body ? (
          <Markdown text={reply.body} hasTask={none} />
        ) : (
          <p className="wish-quiet">{writes ? "Looks how things stand." : ""}</p>
        )}
      </div>
      {reply?.proposals.map((each) => <Proposal key={each.id} of={each} inTalk />)}
      {writes ? null : goals.length ? (
        <Goals of={goals} place={place} />
      ) : made ? null : (
        <Buttons>
          <Button onPress={() => onGoal(talk.words)}>Make it a goal</Button>
        </Buttons>
      )}
    </section>
  )
}

const Goals = ({ of, place }: { of: readonly Goal[]; place: Place }) => (
  <Buttons>
    {of.slice(0, 3).map((goal) => (
      <Button key={goal.id} onPress={() => openGoal(place.factory, place.project.id, goal.id)}>
        Open “{goal.title}”
      </Button>
    ))}
  </Buttons>
)
