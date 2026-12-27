// What customers have now: how it looks, whether it is well, what was seen since it went live, what waits, and what was before.

import { IconExternalLink } from "@tabler/icons-react"
import { useMemo } from "react"
import { useReadSoon } from "../change/soon"
import { openPage, whereOf } from "../ask/confirm"
import { useNow } from "../format"
import { Unread } from "../people/Unread"
import { factories, useFactory } from "../here"
import { goGoal } from "../rooms"
import { useStore } from "../store"
import { addressOf } from "../try/safe"
import { Button, Buttons } from "../ui/Button"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark, StateWord } from "../ui/StateMark"
import { Broken } from "./Broken"
import { Faults, useFaults } from "./Faults"
import { useBack, type Back } from "./GoBack"
import type { Live } from "./ProductTab"
import { useGoing } from "./read"
import { Shown } from "./Shown"
import { Steps } from "./Steps"
import { Waits } from "./Waits"
import { isBroken } from "./bad"
import { beforeIn, moment, PLACE, type LivePlace, type Release } from "./words"

const CHANGES = ["releases.go_live", "releases.roll_back", "places.remove", "copies.restore"] as const
const TITLE: Record<(typeof CHANGES)[number], string> = { "releases.go_live": "Going live", "releases.roll_back": "Going back", "places.remove": "The place is closed", "copies.restore": "A copy is put back" }

export function NowLive({ of, onWhere }: { of: Live; onWhere: () => void }) {
  const { project, name, place, releases, live } = of
  const back = useBack(project, live, releases)
  const going = useGoing(CHANGES, project)
  const watch = useReadSoon("releases.watch", live ? { project, release: live.id } : null, project)
  const faults = useFaults(project)
  const broken = !!place && isBroken(place)
  const seen = watch?.data ?? null
  const before = beforeIn(releases).filter(({ id }) => id !== live?.id)
  return (
    <>
      {broken ? <Broken project={project} name={name} place={place} live={live} lines={seen?.lines ?? []} back={back} reported={faults.open > 0} /> : null}
      {going && !(back.busy && going.operation === "releases.roll_back") ? <Steps job={going} title={TITLE[going.operation as (typeof CHANGES)[number]]} silent="Your website goes on. Only the factory does not answer at this moment." /> : null}
      {live ? <Hero project={project} live={live} place={place} quiet={broken} /> : <Bare place={place} onWhere={onWhere} />}
      {broken ? null : back.view}
      {live && seen && (seen.lines.length || seen.ok !== null) ? (
        <Section title="Since it is live" says={seen.ok === null ? "It is too early to say how it does." : seen.ok ? "It does what it should." : "Not all is as it should be."}>
          {seen.ok ? (
            <RowList label="Since it is live">
              {seen.lines.map((line, i) => (
                <Row key={i} lead={<StateMark of="done" quiet />} title={line} />
              ))}
            </RowList>
          ) : (
            // Which of them is wrong nobody says, so none of them gets a mark.
            <ul className="product-lines">
              {seen.lines.map((line, i) => (
                <li key={i} dir="auto">
                  {line}
                </li>
              ))}
            </ul>
          )}
        </Section>
      ) : watch?.is === "failed" ? (
        <Unread title="How it does could not be asked" why={watch.why} holds="Your product itself, and going back." />
      ) : null}
      <Waits project={project} releases={releases} live={live} />
      <Faults of={faults} project={project} />
      {before.length ? <Before project={project} of={before} back={back} /> : null}
    </>
  )
}

/** The version that customers have. */
function Hero({ project, live, place, quiet }: { project: string; live: Release; place: LivePlace | null; quiet: boolean }) {
  const now = useNow()
  const factory = useFactory()
  const all = useStore(factories, (each) => each)
  const known = useMemo(() => all.map(whereOf), [all])
  const own = place?.domains.find(({ state }) => state === "ok")
  // An address that somebody else wrote is only opened when it is one, and never when it leads into this app.
  const address = addressOf(own ? `https://${own.host}` : live.url, location.href, known)
  const say = place ? PLACE[place.state] : PLACE.well
  const since = live.at ?? place?.since
  return (
    <div className="product-hero">
      <Shown project={project} goals={live.goals} />
      <div className="product-now">
        <StateWord of={say.mark} says={say.word} />
        <h2>
          <bdi>{live.name}</bdi>
        </h2>
        <p className="product-quiet">
          Version {live.id}
          {since ? `, since ${moment(since, now)}` : ""}.
        </p>
        {place?.says && !quiet ? <p>{place.says}</p> : null}
        {live.watched && !quiet ? <p>{live.watched}</p> : null}
        <Buttons>
          {"url" in address ? (
            <Button icon={IconExternalLink} onPress={() => openPage(address.url)}>
              Open the website
            </Button>
          ) : null}
          {live.goals.length ? <Button onPress={() => goGoal(factory, project, live.goals.at(-1)!)}>The goal</Button> : null}
        </Buttons>
        {"no" in address && address.no === "far" ? <p className="product-quiet">It has no address for visitors from outside yet. It opens only on the computer of the factory.</p> : null}
      </div>
    </div>
  )
}

/** There is a place, and no version of the product in it. */
function Bare({ place, onWhere }: { place: LivePlace | null; onWhere: () => void }) {
  const say = PLACE[place?.state ?? "empty"]
  return (
    <div className="product-bare">
      <StateWord of={say.mark} says={say.word} />
      <p>{place?.says || "The first time a goal is proven, you decide here when your customers get it."}</p>
      {place ? (
        <Button kind="link" onPress={onWhere}>
          Look at where it will run
        </Button>
      ) : null}
    </div>
  )
}

/** The versions that customers had. The one right before now can be had back in one step, and only that one. */
function Before({ project, of, back }: { project: string; of: readonly Release[]; back: Back }) {
  const now = useNow()
  const factory = useFactory()
  return (
    <Section title="Before">
      <RowList label="Before">
        {of.map((one) => (
          <Row
            key={one.id}
            lead={<span className="product-number">{one.id}</span>}
            title={<bdi>{one.name}</bdi>}
            says={[one.at ? `Went live ${moment(one.at, now)}` : "", one.state === "went_back" ? `Taken back. ${one.why}`.trim() : ""].filter(Boolean).join(" · ")}
            onOpen={one.goals.length ? () => goGoal(factory, project, one.goals.at(-1)!) : undefined}
            act={
              one.id === back.to ? (
                <Button kind="bare" busy={back.busy} off={back.off} onPress={back.press}>
                  Go back to this…
                </Button>
              ) : null
            }
          />
        ))}
      </RowList>
    </Section>
  )
}
