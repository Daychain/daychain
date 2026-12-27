// One thing that the factory made for itself: why, what it is, what the trial showed, and the answer that it waits for.

import { After } from "../connect/After"
import { Side } from "../connect/Side"
import { useAll, useDo } from "../connect/use"
import { useAround } from "../settings/around"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Facts, type Fact } from "../ui/Facts"
import { Loading } from "../ui/Loading"
import { StateMark } from "../ui/StateMark"
import { closeSheet } from "./asked"
import { markOf, missedOf, nowOf, titleOf, trialOf, type Wish } from "./wishes"
import { useFresh } from "./shape"

export function MadeOne({ of }: { of: string }) {
  const { project } = useAround()
  const { list } = useAll("wishes.list", {}, project?.id)
  const wish = list.data?.items.find(({ id }) => id === of)
  return (
    <Side open onClose={closeSheet} title={wish ? titleOf(wish) : "Made by itself"} foot={wish ? <Foot of={wish} /> : undefined}>
      {wish ? <Whole of={wish} /> : list.is === "loading" ? <Loading shape="talk" what="What it made" /> : <p>This is not on the list any more.</p>}
    </Side>
  )
}

function Whole({ of }: { of: Wish }) {
  const facts: Fact[] = [
    [
      "Now",
      <span key="now" className="how-now">
        <StateMark of={markOf(of)} />
        {nowOf(of)}
      </span>,
    ],
    ["Why", missedOf(of)],
    ...(trialOf(of) ? [["The trial", trialOf(of)] as const] : []),
  ]
  return (
    <div className="how-one">
      <Facts of={facts} />
      {of.made?.says.length ? (
        <section className="how-text">
          <h3>What it is</h3>
          <ul className="how-list">
            {of.made.says.map((each, i) => (
              <li key={i}>{each}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

function Foot({ of }: { of: Wish }) {
  const { project } = useAround()
  const fresh = useFresh()
  const build = useDo("wishes.build", project?.id)
  const settle = useDo("wishes.settle", project?.id)
  const undo = useDo("wishes.undo", project?.id)
  const answer = (take: boolean): void => {
    if (of.made) void settle.send({ wish: of.id, seen: of.made.seen, take }, { says: take ? "letting it in" : "leaving it out" }).then((end) => end.is === "done" && (fresh(), say(take ? "It is in use from the next task on" : "It stays out")))
  }
  const waits = of.state === "waiting" && of.made !== null && settle.drawn
  const begins = of.state === "collecting" && build.drawn
  const out = of.state === "in" && undo.drawn
  if (!waits && !begins && !out) return null
  return (
    <div className="how-foot">
      <After of={build} still="Nothing was made." />
      <After of={settle} />
      <After of={undo} still="It is still in use." />
      {begins ? (
        <>
          <p className="how-says">It costs a little, inside the limit for this kind of work. Nothing goes in before another model read it.</p>
          <Buttons>
            <Button busy={build.busy} off={build.off} onPress={() => void build.send({ wish: of.id }, { says: "making it" })}>
              {build.now.is === "works" ? "Somebody makes it…" : "Make it now"}
            </Button>
          </Buttons>
        </>
      ) : null}
      {waits ? (
        <Buttons>
          <Button kind="main" busy={settle.busy} off={settle.off} onPress={() => answer(true)}>
            Let it in…
          </Button>
          <Button off={settle.busy ? "One moment." : settle.off} onPress={() => answer(false)}>
            Leave it out
          </Button>
        </Buttons>
      ) : null}
      {out ? (
        <Buttons>
          <Button busy={undo.busy} off={undo.off} onPress={() => void undo.send({ wish: of.id }, { says: "taking it out" }).then((end) => end.is === "done" && (fresh(), say("It is taken out. The team works without it from the next task on")))}>
            Take it out again
          </Button>
        </Buttons>
      ) : null}
    </div>
  )
}
