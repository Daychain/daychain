import { useState } from "react"
import type { Id } from "@protocol"
import { useList, useRead } from "../calls"
import { Button } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Window } from "../ui/Window"
import { Outcome } from "./Reading"
import { Shot } from "./Pictures"
import { TextOf } from "./TextOf"
import { By, type Actor } from "./Who"
import { whoTried, type PointNow } from "./points"
import { keptAs, noIds, seenHow, sizeOf, type Agent, type Agreed, type Check, type Names, type Seen } from "./words"

const NO_NAMES: Names = new Map()

const isPicture = (seen: Seen): boolean => seen.kind === "screenshot"
/** What can be read as text. A recording is played by nothing here yet, so only its name stands there. */
const isText = (seen: Seen): boolean => ["command", "http", "log", "network", "mail"].includes(seen.kind)

type Props = {
  project: Id
  point: PointNow
  surface: Agreed["assertions"][number]["surface"]
  check: Check
  agents: readonly Agent[]
  /** Who found that it does not hold, when that is on the record. */
  by: Actor | null
  onPicture: (seen: Seen) => void
}

/** What was done and seen for one point: the picture, what was seen, who tried it and when. All of it is from the record. */
export function Proof({ project, point, surface, check, agents, by, onPicture }: Props) {
  const [tries] = useList("attempts.list", by ? null : { project, limit: 200 })
  const [read, setRead] = useState<Seen | null>(null)
  // Who it was is found by the time of the run, so it says nothing of one that was taken over from before.
  const id = by || point.verdict?.fresh === false ? null : whoTried(check, tries.data?.items ?? [])
  const who = by ?? (id ? { kind: "agent", id, name: agents.find((agent) => agent.id === id)?.name ?? id } : null)
  const picture = point.proof.find(isPicture)
  const texts = point.proof.filter(isText)
  return (
    <div className="goal-proof">
      {picture ? <Shot project={project} seen={picture} alt={picture.note || point.title} onOpen={() => onPicture(picture)} /> : null}
      <div className="goal-proof-words">
        <p>{point.verdict?.observed ? noIds(point.verdict.observed, NO_NAMES) : point.state === "done" ? "It was tried, and it holds." : "Nothing was written down about it."}</p>
        {point.verdict?.result === "pass" && !point.proof.length ? <p className="goal-proof-none">Somebody says that it holds, but there is nothing to look at. So it does not count as proven.</p> : null}
        <By who={who} at={point.at}>
          {seenHow(surface)}
          {point.verdict?.fresh === false ? ", in an earlier try" : ""}.
        </By>
        {texts.length ? (
          <div className="buttons">
            {texts.map((seen) => (
              <Button key={seen.id} onPress={() => setRead(seen)}>
                {keptAs(seen.kind)}
              </Button>
            ))}
          </div>
        ) : null}
        <Fold>
          <Kept project={project} point={point} check={check} />
        </Fold>
      </div>
      <Window open={read !== null} onClose={() => setRead(null)} title={read ? keptAs(read.kind) : ""}>
        {read ? <TextOf project={project} seen={read} /> : null}
      </Window>
    </div>
  )
}

/** For who wants to know more: what had to be seen, and whether what was kept is still what was recorded. */
function Kept({ project, point, check }: Pick<Props, "project" | "point" | "check">) {
  const [asked, setAsked] = useState(false)
  const first = point.proof[0]
  const same = useRead("proof.verify", asked && first ? { project, run: first.run, proof: first.id } : null)
  const facts: Fact[] = [["Right when", point.behaviour]]
  if (point.proof.length) facts.push(["Kept", point.proof.map((seen) => `${keptAs(seen.kind)}, ${sizeOf(seen.bytes)}`).join(". ")])
  facts.push(["Version", check.revision.slice(0, 8)])
  return (
    <>
      <Facts of={facts} />
      {first ? (
        asked && (same.is === "there" || same.is === "old") ? (
          <p role="status">{same.data.same ? "It is the file that was recorded. Nobody changed it." : "This is not the file that was recorded. Do not trust it, and have the point tried again."}</p>
        ) : (
          <Button onPress={() => setAsked(true)} busy={asked && same.is === "loading"}>
            Look whether somebody changed it
          </Button>
        )
      ) : null}
      {asked && same.is === "failed" ? <Outcome of={{ is: "no", why: same.why }} says="your question" /> : null}
    </>
  )
}
