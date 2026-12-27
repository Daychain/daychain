import { IconHistory, IconPlus } from "@tabler/icons-react"
import { useMemo } from "react"
import type { Id } from "@protocol"
import { useList, useRead } from "../calls"
import { Slash } from "../find/Slash"
import { Held } from "../goal/Held"
import { Message } from "../goal/Message"
import { NotRead, Reading } from "../goal/Reading"
import { wordsIn, writes, type Said } from "../goal/said"
import { isOfGoal, type Chat } from "../goal/title"
import { useMoreUntil, useTeam } from "../goal/use"
import { useFactory } from "../here"
import { usePlace } from "../place"
import { useTabDraft } from "../remember"
import type { ScreenProps } from "../tabs"
import { IconButton } from "../ui/Button"
import { AgentFace } from "../ui/Faces"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { sayWhen } from "../ui/When"
import { Writing } from "../ui/Writing"
import { NEW, draftOf } from "./ways"
import { QuinRoom } from "./Quin"
import { TalkPane } from "./TalkPane"
import { useTelling, WRITES } from "./telling"
import { useHasRooms } from "./list"
import "../styles/colleague.css"

const PART = 200

/** The room of Quin, and in a factory without rooms the talks with the foreman of before. */
export function Foreman(props: ScreenProps) {
  const can = useHasRooms(props.project)
  if (can === "unknown") return <Loading shape="talk" what="The talk" />
  return can === "yes" || can === "away" ? <QuinRoom project={props.project} arg={props.arg} /> : <Before {...props} />
}

/**
 * The talk with the foreman about a project. `arg` is one talk, "new", or nothing for the latest. What was said about a
 * goal stands at that goal and is not among these.
 */
function Before({ project, arg }: ScreenProps) {
  const [chats] = useList("chats.list", { project, limit: PART })
  const all = useMemo(() => (chats.data?.items ?? []).filter((chat) => !isOfGoal(chat)).sort((a, b) => b.updated - a.updated), [chats.data])
  if (chats.is === "loading" && !arg) return <Loading shape="talk" what="The talk" />
  // Which one is the latest is not known then, and a new one would look as if nothing had been said.
  if (chats.is === "failed" && !arg) return <NotRead why={chats.why} what="The talk with Quin" works="The goals and everything in them." until="What you typed is kept." />
  const id = arg === NEW ? null : arg || all[0]?.id || null
  return <One key={id ?? NEW} project={project} id={id} all={all} fresh={arg === NEW} />
}

const NONE: readonly Said[] = []

function One({ project, id, all, fresh }: { project: Id; id: Id | null; all: readonly Chat[]; fresh: boolean }) {
  const { bench } = useFactory()
  const { tab } = usePlace()
  const it = useRead("projects.get", { project })
  const [talk, more] = useList("chats.get", id ? { chat: id, limit: PART } : null)
  useMoreUntil(talk, more, false)
  const said = useMemo(() => (talk.data ? wordsIn(talk.data.items).sort((a, b) => a.at - b.at) : NONE), [talk.data])
  const agents = useTeam(project)
  const [text, setText] = useTabDraft(draftOf(project, id))
  const busy = writes(talk.data?.items ?? [])
  const telling = useTelling(project, id, busy)
  const name = it.data?.name

  const send = async (jump: () => void) => {
    const into = await telling.send(text.trim())
    if (into === null) return
    setText("")
    // The tab goes on to the talk that was just begun.
    if (into !== id && tab) bench.turn(tab, `foreman:${into}`)
    jump()
  }
  const go = (to: string) => (tab ? bench.turn(tab, to) : bench.open(to, { ws: project }))
  const before = (): MenuItem[] => all.map((chat) => ({ id: chat.id, label: chat.title || "Without a title", says: sayWhen(chat.updated, Date.now()), checked: chat.id === id, onSelect: () => go(`foreman:${chat.id}`) }))
  return (
    <TalkPane
      place={`${project}/foreman/${id ?? NEW}`}
      talk={`${project}/foreman`}
      said={said}
      row={(each) => (each.is === "said" ? <Message said={each} project={project} agents={agents} /> : null)}
      above={
        <>
          <header className="colleague-head">
            <AgentFace id="foreman-1" name="Quin" size="l" state={busy ? "working" : "idle"} quiet />
            <div>
              <h1>Quin</h1>
              <p>{name ? `Leads the work on ${name}` : "Leads the work"}</p>
            </div>
            <span className="page-act">
              {all.length > 1 || (all.length && !id) ? (
                <MenuButton label="Earlier talks" placement="bottom-end" items={before}>
                  <Icon of={IconHistory} />
                </MenuButton>
              ) : null}
              {telling.drawn && id ? <IconButton icon={IconPlus} label="Begin a new talk" onPress={() => go(`foreman:${NEW}`)} /> : null}
            </span>
          </header>
          <Held project={project} />
          {id ? (
            <Reading got={talk} shape="talk" what="The talk" works="The goals and everything in them." until="What you typed is kept." inside>
              {() => null}
            </Reading>
          ) : null}
          {!id || (talk.is === "there" && !said.length) ? <p className="talk-first">Ask how something stands, or say what should be different. Quin answers from what is on the record, and asks you before anything is changed.</p> : null}
        </>
      }
      foot={
        telling.drawn
          ? (jump) => (
              <>
                {telling.news}
                <Writing
                  asks="Say something to Quin"
                  reader={busy ? "Quin still writes." : "Quin reads it and answers."}
                  value={text}
                  onChange={setText}
                  finds={Slash}
                  onSend={() => void send(jump)}
                  off={telling.off ?? (busy ? WRITES : undefined)}
                  sending={telling.busy}
                  act={telling.stop ?? undefined}
                  autoFocus={fresh}
                />
              </>
            )
          : undefined
      }
    />
  )
}
