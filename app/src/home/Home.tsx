// Home: what needs you, and what is new, over all factories. Every part comes when its answer comes, and a factory that does
// not answer costs one line. The field for a wish stays at the bottom.

import { useMemo } from "react"
import { Waits } from "../ask/Waits"
import { callsOf, detailsOf, wordsOf } from "../calls"
import { useNow } from "../format"
import { usePlace } from "../place"
import { useTabScroll } from "../remember"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Loading } from "../ui/Loading"
import { Page } from "../ui/Page"
import { StateMark } from "../ui/StateMark"
import { TroubleCard } from "../ui/Trouble"
import { beginWish } from "../wish/begin"
import { WishField } from "../wish/Field"
import { WAYS } from "../wish/open"
import { CanTry } from "./CanTry"
import { NotWell } from "./NotWell"
import { OnItsWay } from "./OnItsWay"
import { useAway } from "./places"
import { useAfter, useHome, useLook, type Unknown } from "./read"
import { Since } from "./Since"
import { WhoWorks } from "./WhoWorks"
import "../styles/home.css"

/** After this whoever did not answer yet is not waited for. */
const PATIENT_MS = 300
const EXAMPLES = ["Customers can cancel an order themselves", "The letters on the phone are too small", "I want to see each morning what was sold"]

/** One factory that answers, but not with what waits. It is never told as "nothing". */
function NoList({ of, alone, several }: { of: Unknown; alone: boolean; several: boolean }) {
  const { factory, name, why, away } = of
  if (!why) return null
  const again = away || why.retry !== null
  return (
    <TroubleCard
      inside={!alone}
      title={several ? `What waits for you in ${name} could not be loaded` : "The list of what waits could not be loaded"}
      works={away ? "What you write stays in the field, and your answers from before are kept." : "Your goals, the talk, and the field below. Nothing you wrote is lost."}
      we={again ? "We ask the factory again by ourselves. Until we know it, this page does not say that you have nothing to do." : wordsOf(why, name).what}
      you={again ? "Nothing. Or try it now." : wordsOf(why, name).now || "Try it now, or copy the details for who looks after the factory."}
      onRetry={() => callsOf(factory).tryNow()}
      details={detailsOf(why)}
    />
  )
}

export function Home({ tabId }: ScreenProps) {
  const now = useNow()
  const home = useHome(now)
  const { active } = usePlace()
  const patient = useAfter(PATIENT_MS)
  const scroll = useTabScroll<HTMLDivElement>(tabId)
  const { seen, here, out, places, things, unknown, works, finished } = home
  const waits = useMemo(() => ({ things, unknown: [] }), [things])
  useLook(here, active)
  const away = useAway(seen)
  const well = { away, unread: home.unread, here, out, places, works, finished, now }

  const reading = unknown.filter(({ why }) => !why)
  const broken = unknown.filter(({ why }) => why)
  const known = seen.length - unknown.length
  const waitFor = seen.length > 0 && (known + broken.length === 0 || (reading.length > 0 && (!patient || known === 0)))
  // Nothing is known at all: then the whole page is about that.
  const dark = seen.length > 0 && !waitFor && known === 0 && !things.length && !works.length && !finished.length
  const fresh = home.goalsKnown && !unknown.length && !things.length && !works.length && !finished.length

  return (
    <div className="home">
      <div className="home-scroll" ref={scroll} tabIndex={-1}>
        <Page>
          {waitFor ? (
            <Loading shape="page" what="Home" />
          ) : dark ? (
            <>
              {broken.slice(0, 1).map((each) => (
                <NoList key={each.factory.id} of={each} alone several={seen.length > 1} />
              ))}
              <NotWell {...well} />
            </>
          ) : fresh ? (
            <>
              <Empty title="Nothing here yet" act={places.length ? EXAMPLES.map((each) => <Button key={each} onPress={() => beginWish(each)}>{each}</Button>) : undefined}>
                {places.length ? "Say what you want to make better, in your own words. The team asks what it needs to know and shows a list before anything starts." : "This factory has no project yet. A project is what the team works on: a website, an app, a program."}
              </Empty>
              <NotWell {...well} />
            </>
          ) : (
            <>
              <Since home={home} away={away} now={now} />
              {broken.filter(({ away }) => !away).map((each) => (
                <NoList key={each.factory.id} of={each} alone={false} several={seen.length > 1} />
              ))}
              {/* What is not known is said above and below, in words for the whole page. */}
              <Waits of={waits} ways={WAYS} />
              {reading.length && !things.length ? <Loading shape="list" what="What waits for you" /> : null}
              {things.length || unknown.length ? null : (
                <p className="home-calm">
                  <StateMark of="done" quiet />
                  <span>When something is yours to say, it stands here.</span>
                </p>
              )}
              <CanTry finished={finished} works={works} />
              <OnItsWay works={works} places={places} />
              <NotWell {...well} />
              <WhoWorks works={works} />
            </>
          )}
        </Page>
      </div>
      <div className="home-foot">
        <WishField place="home" main />
      </div>
    </div>
  )
}
