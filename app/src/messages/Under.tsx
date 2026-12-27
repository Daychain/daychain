import type { Id } from "@protocol"
import { useDoingSoon } from "../change/soon"
import { useFactory } from "../here"
import { goPage } from "../rooms"
import { Button } from "../ui/Button"
import { useNow } from "../format"
import { Below } from "./Below"
import { Held } from "./Held"
import type { Message, Out } from "./outbox"
import { lineOf } from "./plain"
import { QUIN } from "./receiver"
import { useSay } from "./pressed"
import { Seen, useKnown } from "./Words"

type Turn = NonNullable<Message["turns"]>[number]

/** So long a question may stand before its writer is offered somebody who answers. */
const ALONE_MS = 10 * 60_000
/** It ends with the sign for a question, of any script. */
const asks = (text: string): boolean => /[?？؟]["”»)\s]*$/.test(text.trim())

type Props = {
  message: Message
  project: Id
  /** I wrote it. */
  mine: boolean
  /** Nobody said anything after it. */
  latest?: boolean
}

/**
 * What stands under a message: who has it and how far that is, and under an answer what came of it. When all is said there
 * is nothing, because then the answer itself is there.
 */
export function Under({ message, project, mine, latest = false }: Props) {
  const turns = (message.turns ?? []).filter(({ says, state, reason }) => says || (state === "failed" && reason === "too-late"))
  return (
    <>
      {turns.map((turn, i) => (
        <OfTurn key={turn.id ?? i} turn={turn} message={message} project={project} mine={mine} latest={latest} />
      ))}
      <CameOfIt message={message} project={project} mine={mine} />
    </>
  )
}

function OfTurn({ turn, message, project, mine, latest }: { turn: Turn; message: Message; project: Id; mine: boolean; latest: boolean }) {
  const factory = useFactory()
  const again = useDoingSoon("messages.again", project)
  const say = useSay()
  const now = useNow()
  const ask = async (to?: string) => say(await again.send({ project, message: message.id, ...(to ? { to } : {}) }, { says: "your question" }), "")
  const askQuin = (
    <Button kind="link" busy={again.busy} off={again.off} onPress={() => void ask(QUIN)}>
      Ask Quin
    </Button>
  )
  if (turn.state === "people") {
    // Only its writer has to know that nobody answers by itself, and only as long as nobody did.
    if (!mine || !latest) return null
    const alone = asks(message.body) && now - message.at >= ALONE_MS && again.drawn
    return <Below act={alone ? askQuin : null}>{alone ? "Nobody has answered yet." : turn.says}</Below>
  }
  const failed = turn.state === "failed"
  const late = turn.reason === "too-late"
  return (
    <Below
      bad={failed}
      act={
        <>
          {mine && (turn.again || late) && again.drawn ? (
            <>
              <Button kind="link" busy={again.busy} off={again.off} onPress={() => void ask()}>
                {late ? "Ask again" : "Try again"}
              </Button>
              {turn.who?.id === QUIN ? null : askQuin}
            </>
          ) : null}
          {turn.reason === "no-money" ? (
            <Button kind="link" onPress={() => goPage(factory, "limits")}>
              Limits and use
            </Button>
          ) : null}
        </>
      }
    >
      {turn.says}
      {late && !/still want to know/i.test(turn.says) ? " Still want to know?" : null}
    </Below>
  )
}

/** A wish that was handed on, word that will come, work that waits, and from when an answer is. */
function CameOfIt({ message, project, mine }: { message: Message; project: Id; mine: boolean }) {
  const withdraw = useDoingSoon("messages.withdraw", project)
  const say = useSay()
  const go = useKnown(project)
  const { wish, promise, held, record } = message
  // One press takes back everything that came of this answer, so there is one button for both.
  const back = withdraw.drawn && (wish?.back || (promise && !promise.kept)) && (mine || message.to.length > 0)
  const take = back ? (
    <Button kind="link" busy={withdraw.busy} off={withdraw.off} tip={wish ? "Nothing will be made of it" : "You will not hear about it"} onPress={async () => say(await withdraw.send({ project, message: message.id }, { says: "that it is taken back" }), "")}>
      Take back
    </Button>
  ) : null
  return (
    <>
      {wish ? (
        <Below
          act={
            <>
              {wish.became ? (
                <Button kind="link" onPress={() => go(wish.became!)}>
                  {wish.became.kind === "goal" ? "Open the goal" : "Open the task"}
                </Button>
              ) : null}
              {take}
            </>
          }
        >
          <Seen text={lineOf(wish.says, 400)} />
        </Below>
      ) : null}
      {promise ? (
        <Below act={wish ? null : take}>
          <Seen text={lineOf(promise.says, 400)} />
        </Below>
      ) : null}
      {held ? <Held held={held} project={project} /> : null}
      {record ? <Below>{record.says}</Below> : null}
    </>
  )
}

/** The line of a message that is still on its way. This is the only one that this device says by itself. */
export function OnItsWay({ out }: { out: Out }) {
  if (out.is === "there") return null
  return <Below>{out.is === "unsure" ? "We do not know yet if it arrived. We ask the factory, and do not send it twice." : "Sending"}</Below>
}
