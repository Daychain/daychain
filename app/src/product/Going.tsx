// Going live, beside the goal or the page Live: one card that says exactly what will happen, two answers, the steps as they
// happen, and whether it is well. What was offered stays readable after the answer.

import { useEffect, useState } from "react"
import { useCanSoon, useReadSoon } from "../change/soon"
import { isThere, useAll } from "../connect/use"
import { useMay } from "../here"
import { Pane } from "../goal/Pane"
import { NeedsYes } from "../ask/NeedsYes"
import { Unread } from "../people/Unread"
import { useOpen, useTabName } from "../place"
import { Wrong } from "../start/Shape"
import { THIS } from "../start/where"
import type { ScreenProps } from "../tabs"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Lines } from "../settings/Line"
import { Loading } from "../ui/Loading"
import { PageHead } from "../ui/Page"
import { StateWord } from "../ui/StateMark"
import { LastHeard } from "../ui/Trouble"
import { BackAlone } from "./Alone"
import { NotYet } from "./NotYet"
import { useAct, useGoing, useLiveAgain, useLiveFresh, useProduct } from "./read"
import { ReleaseCard } from "./ReleaseCard"
import { withoutCommands } from "./said"
import { Steps } from "./Steps"
import { RELEASE, waitsIn, type Release } from "./words"
import "../styles/settings.css"
import "../styles/start.css"
import "./styles/product.css"

const EMPTY = "When all promises of a goal are proven, the offer stands here."
const NAMES = ["releases.go_live"] as const

/** It is opened with a version, or with a goal: then with the version that brings this goal to customers. */
export function releaseFor(arg: string, releases: readonly Release[]): Release | null {
  const own = releases.find(({ id }) => id === arg)
  if (own) return own
  const with_ = releases.filter(({ goals }) => goals.includes(arg))
  return waitsIn(with_, null)[0] ?? with_.sort((a, b) => Number(b.id) - Number(a.id))[0] ?? null
}

export function Going({ project: given, arg, tabId }: ScreenProps) {
  const { here } = useProduct(given)
  const project = given || here?.project.id || ""
  const can = useCanSoon("releases.list", project)
  const { list } = useAll("releases.list", project ? { project } : null, project)
  useLiveFresh(project)
  const release = releaseFor(arg, list.data?.items ?? [])
  useTabName(release?.name)
  if (!isThere(can) && can !== "unknown") return <Pane keep={tabId}><Empty title="It cannot be put live from here yet">This factory has no way to your customers. The page Live says how you take the finished work along.</Empty></Pane>
  if (list.is === "failed") return <Pane keep={tabId}><Unread title="The offer could not be loaded" why={list.why} holds="The proof of the goal. Nothing goes live while this page is not there." /></Pane>
  if (list.is === "loading" || can === "unknown") return <Pane keep={tabId}><Loading shape="result" what="The offer" /></Pane>
  if (!release) return <Pane keep={tabId}><Empty title="Nothing waits to go live">{EMPTY}</Empty></Pane>
  return <One key={release.id} project={project} release={release} at={list.is === "old" ? list.at : null} tabId={tabId} />
}

function One({ project, release: first, at, tabId }: { project: string; release: Release; at: number | null; tabId: string }) {
  const open = useOpen()
  const owner = useMay("owner")
  const got = useReadSoon("releases.get", { project, release: first.id }, project)
  const places = useAll("places.list", { project }, project)
  const live = useAct("releases.go_live", project)
  const refuse = useAct("releases.refuse", project)
  const prepare = useAct("releases.prepare", project)
  const running = useGoing(NAMES, project)
  const again = useLiveAgain(project)
  const [not, setNot] = useState(false)
  // What was offered stays on the page while it goes live: the factory has no offer any more by then.
  const [kept, setKept] = useState(got?.data?.offer ?? null)
  const release = got?.data?.release ?? first
  const offer = got?.data?.offer ?? null
  useEffect(() => {
    if (offer) setKept(offer)
  }, [offer])
  const shown = offer ?? kept
  const place = places.list.data?.items.find(({ id }) => id === shown?.place) ?? null
  const { now } = live
  const working = now.is === "works" ? now.job : running && release.state !== "live" && !["not_ready", "went_back", "replaced"].includes(release.state) ? running : null
  const done = release.state === "live" || release.state === "went_back" || release.state === "replaced"
  const answers = !!offer && !working && !done && now.is !== "asks" && live.drawn
  const yes = async (): Promise<void> => {
    if (!offer) return
    const end = await live.send({ project, release: release.id, offer: offer.id, seen: offer.seen }, { says: "going live" })
    if (end.is === "done") say("Your customers have it now")
  }
  return (
    <>
      <Pane
        keep={tabId}
        foot={
          answers ? (
            <div className="product-foot">
              <p>You get one more look, in a window of {THIS}.</p>
              <Buttons>
                {refuse.drawn ? (
                  <Button off={refuse.off} onPress={() => setNot(true)}>
                    Not yet…
                  </Button>
                ) : null}
                <Button kind="answer" busy={live.busy} off={live.off ?? (got?.is === "old" ? "The offer is not up to date. We ask for it again." : undefined)} onPress={() => void yes()}>
                  Put it live…
                </Button>
              </Buttons>
            </div>
          ) : null
        }
      >
        <PageHead title={<bdi>{release.name}</bdi>} says={done ? undefined : "What goes to your customers when you say yes."} />
        {at === null ? null : <LastHeard at={at} />}
        {done ? <Went release={release} onLive={() => open("live")} /> : null}
        {now.is === "asks" ? <NeedsYes ask={now.ask} /> : null}
        {live.why ? <Wrong what={withoutCommands(live.why.what)} now={live.why.now} act={<Button onPress={() => (live.again(), again())}>Read the offer again</Button>} /> : null}
        {working ? <Steps job={working} title="Going live" silent="Your website goes on. Only the factory does not answer at this moment." /> : null}
        {got?.is === "loading" ? (
          <Loading shape="result" what="The offer" />
        ) : got?.is === "failed" ? (
          <Unread title="The offer could not be loaded" why={got.why} holds="The proof of the goal. Nothing goes live while this page is not there." />
        ) : shown ? (
          <>
            <ReleaseCard project={project} release={release} offer={shown} place={place} still={!answers} />
            {place && place.kind === "live" && answers ? (
              <Lines label="After it is live">
                <BackAlone project={project} place={place} />
              </Lines>
            ) : null}
            {!live.drawn && owner === false ? <p className="product-note">An owner of this factory decides when your customers get it. You see the same page as the owner.</p> : null}
          </>
        ) : done ? null : (
          <Unready release={release} prepare={prepare} project={project} />
        )}
      </Pane>
      {offer ? <NotYet project={project} release={release} offer={offer.id} refuse={refuse} open={not} onClose={() => setNot(false)} /> : null}
    </>
  )
}

/** How it went, above what was offered. */
function Went({ release, onLive }: { release: Release; onLive: () => void }) {
  const { mark, word } = RELEASE[release.state]
  return (
    <div className="product-went">
      <StateWord of={mark} says={release.state === "live" ? "Your customers have it" : word} />
      <p>{release.state === "live" ? release.watched || "We look whether it does well." : release.why}</p>
      <p className="product-quiet">What you were asked is kept in the record, word for word as you saw it.</p>
      <Buttons>
        <Button onPress={onLive}>What is live now</Button>
      </Buttons>
    </div>
  )
}

/** It is still made or tried, or it did not pass. */
function Unready({ release, prepare, project }: { release: Release; prepare: ReturnType<typeof useAct<"releases.prepare">>; project: string }) {
  const { mark, word } = RELEASE[release.state]
  const again = release.state === "not_ready" || release.state === "ready"
  return (
    <div className="product-bare">
      <StateWord of={mark} says={release.state === "ready" ? "The offer has run out" : word} />
      <p dir="auto">{release.state === "ready" ? "It was not answered in time, so it is tried once more before you are asked." : release.why || "The offer stands here when it was tried the way your customers get it."}</p>
      {again && prepare.drawn ? (
        <Buttons>
          <Button kind="main" busy={prepare.busy} off={prepare.off} onPress={() => void prepare.send({ project }, { says: "putting it together" })}>
            Put it together again
          </Button>
        </Buttons>
      ) : null}
      {prepare.why ? <Wrong what={withoutCommands(prepare.why.what)} now={prepare.why.now} /> : null}
    </div>
  )
}
