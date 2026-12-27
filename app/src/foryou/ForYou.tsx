// For you: everything that waits for you, that you answered, that you said, that was said to you, and that was decided
// without you, from all factories. A part reads its lists when it is opened.

import { IconSearch } from "@tabler/icons-react"
import { useCallback, useLayoutEffect, useRef, useState } from "react"
import { useWaiting, type Thing } from "../ask/waiting"
import { useWidth } from "../change/width"
import { useSeen } from "../home/places"
import { useFactory } from "../here"
import { usePick, useTabScroll } from "../remember"
import type { ScreenProps } from "../tabs"
import { showFactory } from "../ui"
import { Button } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Empty } from "../ui/Empty"
import { Field } from "../ui/Field"
import { Page, PageHead } from "../ui/Page"
import { StateMark } from "../ui/StateMark"
import { Alone } from "./Alone"
import { Answered } from "./Answered"
import { isPart, PART_KEY, type Part } from "./part"
import { useSpots } from "./read"
import { Said } from "./Said"
import { ToYou, unseen, useNotices } from "./ToYou"
import { Waiting } from "./Waiting"
import "../styles/foryou.css"

/** From this width on the list and the question stand beside each other. */
const roomOf = (rem: number): "small" | "wide" => (rem < 50 ? "small" : "wide")

export function ForYou({ tabId }: ScreenProps) {
  const [part, setPart] = usePick<Part>(PART_KEY, "waits", isPart)
  const [find, setFind] = useState("")
  const { here, spots, sources, over } = useSpots()
  const { out } = useSeen()
  const waiting = useWaiting(here)
  const notices = useNotices(here)
  const box = useRef<HTMLDivElement | null>(null)
  const scroll = useTabScroll<HTMLDivElement>(tabId)
  const before = useRef(part)
  useLayoutEffect(() => {
    // Another part begins at its top. The same one is where you left it.
    if (before.current !== part) scroll.current?.scrollTo(0, 0)
    before.current = part
    // On a phone the parts are wider than the page, and the one that shows has to be seen.
    box.current?.querySelector('.foryou-segments [aria-checked="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
  }, [part, scroll])
  const room = useWidth(box, "wide", roomOf)
  const around = useFactory()
  const nameOf = useCallback(({ factory }: { factory: Thing["factory"] }): string => sources.find((each) => each.factory === factory)?.name ?? factory.seat.get().name, [sources])

  const lists = { spots, sources, find }
  return (
    <div className="foryou" ref={box}>
      <div className="foryou-scroll" ref={scroll} tabIndex={-1}>
        <Page wide>
          <PageHead title="For you" says={over} />
          <div className="foryou-parts">
            <div className="foryou-segments">
              <Segments
                label="What to see"
                value={part}
                onChoose={(id) => (setPart(id), setFind(""))}
                of={[
                  { id: "waits", name: "Waits for you", count: waiting.things.length },
                  { id: "answered", name: "Answered" },
                  { id: "said", name: "What I said" },
                  { id: "toyou", name: "Said to you", count: unseen(notices) },
                  { id: "alone", name: "Decided without you" },
                ]}
              />
            </div>
            {part === "waits" ? null : <Field label="Find in this list" bare type="search" icon={IconSearch} value={find} onChange={setFind} example="Find in this list" />}
          </div>
          {here.length === 0 ? (
            <Empty title="You are not signed in anywhere" act={<Button onPress={() => showFactory(around.id)}>Sign in</Button>}>
              What waits for you is shown as soon as you are signed in at a factory.
            </Empty>
          ) : part === "waits" ? (
            <Waiting of={waiting} nameOf={nameOf} wide={room === "wide"} onAlone={() => setPart("alone")} />
          ) : part === "answered" ? (
            <Answered {...lists} />
          ) : part === "said" ? (
            <Said {...lists} />
          ) : part === "toyou" ? (
            <ToYou {...lists} here={here} notices={notices} waiting={waiting} onPart={setPart} />
          ) : (
            <Alone {...lists} />
          )}
          {here.length
            ? out.map((factory) => (
                <p key={factory.id} className="foryou-missing">
                  <StateMark of="out" quiet />
                  <span>
                    <b>You are not signed in at {factory.seat.get().name}.</b> What is there is not on this page.
                  </span>
                  <Button kind="bare" onPress={() => showFactory(factory.id)}>
                    Sign in
                  </Button>
                </p>
              ))
            : null}
        </Page>
      </div>
    </div>
  )
}
