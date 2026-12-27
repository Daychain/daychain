// Saying something to the foreman, in the talk that there is or in a new one. The talk of a goal and the one of a project
// both do it this way.

import { useRef, type ReactNode } from "react"
import type { Id } from "@protocol"
import { IconPlayerStop } from "@tabler/icons-react"
import { Outcome } from "../goal/Reading"
import { useDoing } from "../goal/use"
import { useAction } from "../place"
import { Button } from "../ui/Button"

export const WRITES = "Quin still writes. You can send it in a moment."

type Telling = {
  /** This person can talk with the foreman at all. */
  drawn: boolean
  off: string | undefined
  busy: boolean
  /** Sends it, and resolves with the talk that it stands in. Null when it did not arrive: the words belong back in the field. */
  send: (text: string, first?: string) => Promise<Id | null>
  /** What became of it, when it is not simply there. */
  news: ReactNode
  /** Ends an answer that is being written. Nothing while none is. */
  stop: ReactNode
}

/** `chat`: the talk that there is. `writes`: the foreman is at an answer in it. */
export function useTelling(project: Id, chat: Id | null, writes: boolean): Telling {
  const begin = useDoing("chats.create", project)
  // A talk has its own address, so whether something can be said in it is no matter of the project.
  const tell = useDoing("chats.send")
  const stop = useDoing("chats.stop")
  /** A talk that was begun for a message that then did not arrive. The next one goes into it. */
  const made = useRef<Id | null>(null)

  const send = async (text: string, first = text): Promise<Id | null> => {
    let into = chat ?? made.current
    if (!into) {
      const sent = await begin.send({ project }, { says: "your message" })
      if (sent.is !== "done") return null
      into = made.current = sent.data.id
    }
    return (await tell.send({ chat: into, text: chat ? text : first }, { says: "your message" })).is === "done" ? into : null
  }
  const end = () => void (writes && chat && !stop.off && !stop.busy && stop.send({ chat }, { says: "that it stops" }))
  useAction("chat.stop", end)
  return {
    drawn: begin.drawn && tell.drawn,
    off: tell.off,
    busy: begin.busy || tell.busy,
    send,
    news: (
      <>
        <Outcome of={begin.now} says="your message" />
        <Outcome of={tell.now} says="your message" />
        <Outcome of={stop.now} says="that it stops" />
      </>
    ),
    stop:
      writes && chat && stop.drawn ? (
        <Button kind="bare" icon={IconPlayerStop} onPress={end} busy={stop.busy} off={stop.off} tip="What was written so far stays.">
          Stop
        </Button>
      ) : null,
  }
}
