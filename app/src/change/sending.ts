// Where the notes go, all of them with one press. Best is that the change goes back to its maker with them. A factory that
// cannot do that yet keeps them on the change: whoever is at it at that moment hears of them at once, and nobody else does.
// The button says which of the two happens.

import { useState } from "react"
import type { Id } from "@protocol"
import { plural } from "../format"
import { useDoing } from "../goal/use"
import type { Change } from "../goal/made"
import { say } from "../ui"
import type { Going } from "../calls/index"
import { heardBy, type Desk } from "./desk"
import { saidOf, type Draft, type Notes, type Sent } from "./notes"
import type { File } from "./lines"
import { keep } from "./since"
import { useDoingSoon } from "./soon"

export type Sending = {
  /** The notes that wait, also one that somebody is still writing. */
  waiting: readonly Draft[]
  /** What the button says. */
  name: string
  /** What happens with them then. */
  means: string
  /** Whether anything can be written here at all. */
  drawn: boolean
  off: string | undefined
  busy: boolean
  now: Going<unknown>
  send: () => void
}

type Input = {
  project: Id
  change: Change | null
  /** The lines that the notes are about: how the change was when they were read. */
  seen: string
  files: readonly File[]
  notes: Notes
  sent: Sent | null
  setSent: (sent: Sent) => void
  maker: string
  /** Somebody works on this change now. */
  atIt: string | null
  team: Desk["team"]
}

/** So many notes that were sent back are kept on this device. */
const KEPT = 100
/** The service takes so much of one note that goes back with the change. */
const NOTE_MOST = 4_000

export function useSending({ project, change, seen, files, notes, sent, setSent, maker, atIt, team }: Input): Sending {
  const back = useDoingSoon("changes.send_back", project)
  const add = useDoing("comments.add", project)
  const [how, setHow] = useState<"back" | "add">("add")
  const waiting = notes.all.filter((note) => note.text.trim())
  const many = plural(waiting.length, "note", "notes")
  const goesBack = back.drawn && (change?.state === "in_review" || change?.state === "waits-for-yes")

  const arrived = (gone: readonly Draft[], kept: readonly Draft[]) => {
    notes.gone(new Set(gone.map((note) => note.id)))
    setSent({ at: Date.now(), seen, kept: keep(files), back: [...(sent?.back ?? []), ...kept].slice(-KEPT) })
  }
  const sendBack = async (change: Change) => {
    setHow("back")
    const whole = waiting.filter((note) => note.file === null)
    const single = waiting.filter((note) => note.file !== null)
    const end = await back.send(
      {
        project,
        change: change.id,
        seen,
        text: whole.map((note) => note.text.trim()).join("\n\n") || `There ${single.length === 1 ? "is a note on a single line" : `are ${single.length} notes on single lines`}.`,
        notes: single.map((note) => {
          const { file, line, text } = saidOf(note)
          return { file: file!, line: line ?? 1, text: (line === undefined ? `About the whole file: ${text}` : text).slice(0, NOTE_MOST) }
        }),
      },
      { says: many },
    )
    if (end.is !== "done") return
    arrived(waiting, waiting.map((note) => ({ ...note, open: false })))
    say(maker ? `${maker} has your ${many}` : `Your ${many} went back with the change`)
  }
  const sendEach = async (change: Change) => {
    setHow("add")
    const gone: Draft[] = []
    let heard: string | null = null
    for (const note of waiting) {
      const end = await add.send({ project, change: change.id, ...saidOf(note) }, { says: "your note" })
      // Those before it are there. The others wait, and the reason stands beside the button.
      if (end.is !== "done") break
      heard = heardBy(end.data.told, team) ?? heard
      gone.push(note)
    }
    if (!gone.length) return
    arrived(gone, [])
    const all = plural(gone.length, "note", "notes")
    say(heard ? `${heard} has your ${all}` : `Your ${all} ${gone.length === 1 ? "is" : "are"} on the change`)
  }

  const { off, busy, now } = how === "back" && goesBack ? back : add
  return {
    waiting,
    name: goesBack ? `Send ${waiting.length}${maker ? ` to ${maker}` : " back"}` : atIt ? `Send ${waiting.length} to ${atIt}` : `Put ${many} on the change`,
    means: goesBack ? `${maker || "Its maker"} gets the change back and does it again with your notes.` : atIt ? `${atIt} is at it and hears of your notes at once.` : "Nobody is at it now. Notes stay on the change for whoever opens it next.",
    drawn: add.drawn || goesBack,
    off: goesBack ? back.off : off,
    busy,
    now,
    send: () => {
      if (!change || !waiting.length || busy) return
      void (goesBack ? sendBack(change) : sendEach(change))
    },
  }
}
