// Going one version back. One press leads to the window of the yes, where the factory says what happens. Only when something
// that customers entered would be lost there is a page before it: that has to be read, and only an owner can agree to it.

import { useState, type ReactNode } from "react"
import { needsYes, useRead, type Name as Asked } from "../calls"
import { useMay } from "../here"
import { useNow } from "../format"
import { say } from "../ui"
import { Switch } from "../ui/Choices"
import { Facts } from "../ui/Facts"
import { Became } from "./Became"
import { useAct } from "./read"
import { Steps } from "./Steps"
import { Sure } from "./Sure"
import { losesData, moment, type Release } from "./words"

const NOTHING = {} as const
const SAYS = { says: "going back" } as const
const SILENT = "Your website goes on. Only the factory does not answer at this moment."

export type Back = {
  /** The number of the version that customers get again. Null: there is none, or this person cannot go back. */
  to: string | null
  busy: boolean
  off: string | undefined
  /** It was agreed to, and happens now. */
  going: boolean
  press: () => void
  /** Where it is, or the window before it. It stands once on the page. */
  view: ReactNode
}

/** `live` is what customers have now. Only the version right before it can be had back in one step. */
export function useBack(project: string, live: Release | null, all: readonly Release[]): Back {
  const back = useAct("releases.roll_back", project)
  const me = useRead("me.get", NOTHING)
  const [open, setOpen] = useState(false)
  const to = live?.replaces && back.drawn ? live.replaces : null
  const done = (): void => say(`Version ${to} is live again`)
  // The window of the yes says all of it. Where there is none, or data would be lost, a page of ours comes first.
  const direct = !!live && !losesData(live) && needsYes("releases.roll_back" as Asked, me)
  const press = (): void => {
    if (!live || !to) return
    if (direct) void back.send({ project, release: live.id }, SAYS).then(({ is }) => is === "done" && done())
    else setOpen(true)
  }
  const { now } = back
  return {
    to,
    busy: back.busy,
    off: back.off,
    going: now.is === "works",
    press,
    view:
      live && to ? (
        direct ? (
          now.is === "works" ? (
            <Steps job={now.job} title={`Going back to version ${to}`} silent={SILENT} />
          ) : (
            <Became of={now} />
          )
        ) : (
          <Before project={project} live={live} name={all.find(({ id }) => id === to)?.name ?? null} back={back} open={open} onClose={() => setOpen(false)} onDone={done} />
        )
      ) : null,
  }
}

type Props = { project: string; live: Release; name: string | null; back: ReturnType<typeof useAct<"releases.roll_back">>; open: boolean; onClose: () => void; onDone: () => void }

function Before({ project, live, name, back, open, onClose, onDone }: Props) {
  const now = useNow()
  const owner = useMay("owner") === true
  const [lost, setLost] = useState(false)
  const loses = losesData(live)
  const number = live.replaces!
  const off = !loses ? undefined : !owner ? "Something that customers entered would be lost. Only an owner can agree to that." : lost ? undefined : "Say first that what came in since then may be lost."
  return (
    <Sure
      open={open}
      onClose={() => (setLost(false), onClose())}
      title={`Go back to version ${number}?`}
      name="releases.roll_back"
      // Asked with the data, so that what is lost stands there before anybody agrees to it.
      input={{ project, release: live.id, ...(loses && owner ? { data: true } : {}) }}
      of={back}
      yes={`Go back to version ${number}…`}
      says={SAYS.says}
      off={off}
      reason="Why, for the others"
      steps={`Going back to version ${number}`}
      silent={SILENT}
      onDone={onDone}
    >
      <Facts
        of={[
          ["Customers get", <bdi key="name">{name ?? `Version ${number}`}</bdi>],
          ["What it costs", live.back || "The factory does not say how long it takes."],
          ["What was new", `Version ${live.id} is kept.`],
        ]}
      />
      {loses ? (
        <div className="product-lost">
          <p>
            <b>What customers entered {live.at ? `since ${moment(live.at, now)}` : "since then"} leaves your site.</b> This version changed your data, so the way back leads to the copy from before it.
          </p>
          {owner ? (
            <div className="product-switch">
              <Switch label="What came in since then may be lost" on={lost} onTurn={setLost} />
              <span>What came in since then may be lost</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </Sure>
  )
}
