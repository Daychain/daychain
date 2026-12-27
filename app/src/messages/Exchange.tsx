import { IconChevronRight, IconDots } from "@tabler/icons-react"
import { useEffect, useMemo, useState } from "react"
import type { Id } from "@protocol"
import { useDoingSoon, useReadSoon } from "../change/soon"
import { Outcome } from "../goal/Reading"
import type { State } from "../states"
import { Button } from "../ui/Button"
import { Faces } from "../ui/Faces"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { StateMark } from "../ui/StateMark"
import { Clock } from "./Clock"
import type { Message } from "./outbox"
import { quoted } from "./plain"
import { listed, QUIN } from "./receiver"
import { useSay } from "./pressed"
import { Under } from "./Under"
import { Words } from "./Words"
import "../styles/messages.css"

export type Talk = NonNullable<Message["exchange"]>

const MARK: Record<Talk["state"], State> = { talking: "working", settled: "read", "look-again": "in_review", "by-quin": "read", stopped: "paused" }

/** How it stands. These are the words of the program, and they never stand inside the quotation marks. */
export function standsTalk({ state, by }: Pick<Talk, "state" | "by">): string {
  if (state === "talking") return "talking"
  if (state === "settled") return "settled"
  if (state === "by-quin") return "Quin settled it"
  const who = by?.name ?? "Somebody"
  return state === "look-again" ? `${who} looks again` : by ? `stopped by ${who}` : "stopped"
}

/**
 * What colleagues say to each other, as one line that somebody understands who did not read it: who, about what, and how it
 * stands. It is put together from the fields. What a colleague wrote is only ever the part in quotation marks.
 */
export function Exchange({ talk, project, at, open: first = false }: { talk: Talk; project: Id; at: number; open?: boolean }) {
  const [open, setOpen] = useState(first)
  // Another choice in the menu of the room counts for all of them at once.
  useEffect(() => setOpen(first), [first])
  const stop = useDoingSoon("exchanges.stop", project)
  const allow = useDoingSoon("exchanges.allow", project)
  const say = useSay()
  const who = listed(talk.between.map(({ name }) => name))
  const about = quoted(talk.about)
  const stands = standsTalk(talk)
  const stopped = talk.state === "stopped"
  const items = [
    ...(stop.drawn && talk.state === "talking" ? [{ id: "stop", label: "Stop this talk", says: "They do not begin again about it until you allow it", disabled: !!stop.off, title: stop.off, onSelect: async () => void say(await stop.send({ project, exchange: talk.id }, { says: "that the talk stops" }), "The talk was stopped. The work goes on.") }] : []),
    ...(allow.drawn && stopped ? [{ id: "allow", label: "Let them talk about it again", disabled: !!allow.off, title: allow.off, onSelect: async () => void say(await allow.send({ project, exchange: talk.id }, { says: "that they may talk again" }), "") }] : []),
  ]
  return (
    <section className="exchange" data-open={open || undefined}>
      <div className="exchange-line">
        <button type="button" className="exchange-go" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon of={IconChevronRight} size={14} />
          <Faces of={talk.between.map(({ id, name }) => ({ id, name }))} />
          <span className="exchange-says">
            <b>{who}</b> <q>{about}</q>
          </span>
          <span className="exchange-stands">
            <StateMark of={MARK[talk.state]} quiet />
            {stands}
          </span>
          <Clock at={at} />
        </button>
        {items.length ? (
          <MenuButton label={`What you can do with the talk of ${who}`} items={items} placement="bottom-end">
            <Icon of={IconDots} size={14} />
          </MenuButton>
        ) : null}
      </div>
      {open ? <Inside talk={talk} project={project} /> : null}
    </section>
  )
}

/** Everything that was said in it, and a way to somebody who explains it. */
function Inside({ talk, project }: { talk: Talk; project: Id }) {
  const got = useReadSoon("messages.list", { project, exchange: talk.id, limit: 50 }, project)
  const said = useMemo(() => [...(got?.data?.items ?? [])].sort((a, b) => a.at - b.at), [got?.data])
  const asking = useDoingSoon("messages.post", project)
  const [asked, setAsked] = useState<Message | null>(null)
  const reply = useReadSoon("messages.get", asked ? { project, message: asked.id } : null, project)
  const now = reply?.data ?? asked
  const answer = useReadSoon("messages.get", now?.turns?.[0]?.answer ? { project, message: now.turns[0].answer } : null, project)
  const ask = async () => {
    const last = said.at(-1)
    if (!last) return
    const sent = await asking.send({ project, to: QUIN, thread: talk.task ?? talk.goal ?? undefined, quotes: last.id, text: "What does this mean?" } as never, { says: "your question" })
    if (sent.is === "done") setAsked(sent.data)
  }
  if (got === null || got.is === "loading") return <p className="under">Reads what they said</p>
  if (got.is === "failed") return <p className="under">What they said could not be read. We ask again as soon as the factory says something new.</p>
  return (
    <div className="exchange-inside">
      <ol>
        {said.map((each) => (
          <li key={each.id}>
            <b>{each.from.name}</b> <Clock at={each.at} />
            <Words text={each.body} />
          </li>
        ))}
      </ol>
      {asked && now ? (
        <div className="exchange-means">
          {answer?.data ? (
            <>
              <b>Quin</b> <Clock at={answer.data.at} />
              <Words text={answer.data.body} />
            </>
          ) : (
            <Under message={now} project={project} mine />
          )}
        </div>
      ) : asking.drawn ? (
        <div className="exchange-means">
          <Outcome of={asking.now} says="your question" />
          <Button kind="link" busy={asking.busy} off={asking.off} onPress={() => void ask()}>
            What does this mean?
          </Button>
        </div>
      ) : null}
    </div>
  )
}
