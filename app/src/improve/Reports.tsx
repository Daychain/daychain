// Who said it, and in which words. A report is quoted as it came: what strangers and programs write is text and nothing else.

import { useState } from "react"
import { Button } from "../ui/Button"
import { Section } from "../ui/Page"
import { When } from "../ui/When"
import { inWords } from "../words"
import type { Deeds } from "./deeds"
import { cameFrom, timesOf, type Improvement, type Report, type Whole } from "./words"

/** So many show at first. */
const FIRST = 5
/** From here on a report is folded. */
const LONG = 420
const isLong = (text: string): boolean => text.length > LONG || text.split("\n").length > 7

function Quote({ of, one, deeds }: { of: Report; one: Improvement; deeds: Deeds }) {
  const [whole, setWhole] = useState(false)
  // It says the same as the title of the page when it was the first, and what a program saw often begins with it.
  const title = of.title === one.title || of.text.startsWith(of.title) ? "" : of.title
  const own = of.improvement === one.id
  return (
    <li className="improve-report">
      <p className="improve-who">
        <b>
          <bdi>{of.source === "engine" ? "The factory" : of.by.name.replace(/^the /, "The ")}</bdi>
        </b>
        <span>{cameFrom(of)}</span>
        {timesOf(of.times) ? <span>{timesOf(of.times)}</span> : null}
        <When at={of.last} />
        {!own && deeds.can.unjoin ? (
          <Button kind="link" off={deeds.off} busy={deeds.busy === "improvements.unjoin"} onPress={() => void deeds.unjoin(of.improvement)}>
            Take it out
          </Button>
        ) : null}
      </p>
      {title || of.text ? (
        <blockquote className="improve-said">
          {title ? <p dir="auto">{title}</p> : null}
          {of.text ? (
            <p className={title ? "improve-quiet" : undefined} dir="auto" data-cut={(!whole && isLong(of.text)) || undefined}>
              {of.text}
            </p>
          ) : null}
        </blockquote>
      ) : null}
      {isLong(of.text) ? (
        <Button kind="link" onPress={() => setWhole(!whole)}>
          {whole ? "Show less" : "Show all of it"}
        </Button>
      ) : null}
    </li>
  )
}

export function Reports({ of, deeds, onJoin }: { of: Whole; deeds: Deeds; onJoin: () => void }) {
  const { improvement: one, reports, like } = of
  const [all, setAll] = useState(false)
  const shown = all ? reports : reports.slice(0, FIRST)
  const joined = one.parts.length
  const mayJoin = deeds.can.join && one.state !== "declined" && one.state !== "joined"
  return (
    <Section title="Who said it" says={reports.length > 1 ? `${timesOf(one.times)}${joined ? ", put together as one" : ""}` : undefined}>
      <ul className="improve-reports">
        {shown.map((report) => (
          <Quote key={report.id} of={report} one={one} deeds={deeds} />
        ))}
      </ul>
      {reports.length > shown.length ? (
        <Button kind="link" onPress={() => setAll(true)}>
          Show {reports.length - shown.length} more
        </Button>
      ) : null}
      {like.length ? (
        <p className="improve-text">
          {inWords(like.length)} {like.length === 1 ? "other sounds" : "others sound"} like it:{" "}
          {like.slice(0, 3).map(({ id, title }, i) => (
            <span key={id}>
              {i ? ", " : ""}
              <Button kind="link" onPress={() => deeds.see({ id })}>
                {title}
              </Button>
            </span>
          ))}
          {like.length > 3 ? ` and ${like.length - 3} more` : ""}. Nobody has said that they are the same.
        </p>
      ) : null}
      {mayJoin ? (
        <Button kind="link" onPress={onJoin}>
          Put it together with another
        </Button>
      ) : null}
    </Section>
  )
}
