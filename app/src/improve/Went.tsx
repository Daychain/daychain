// What was tried and what came of it, whether it helped, and everything that happened to one improvement.

import { useState } from "react"
import { useRead } from "../calls"
import type { State } from "../states"
import { Button } from "../ui/Button"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark, StateWord } from "../ui/StateMark"
import { When } from "../ui/When"
import type { Deeds } from "./deeds"
import { plain } from "./said"
import { doneBy, type Whole } from "./words"

type TitleOf = (id: string) => string | undefined
type Tried = Whole["goals"][number]

const TRIED: Record<Tried["state"], { mark: State; word: string }> = {
  asked: { mark: "todo", word: "It is about to begin." },
  open: { mark: "in_progress", word: "Your team is at it." },
  proven: { mark: "done", word: "It is done and proven." },
  failed: { mark: "wrong", word: "It did not help." },
  canceled: { mark: "canceled", word: "It was stopped." },
  refused: { mark: "stuck", word: "It did not begin." },
  gone: { mark: "away", word: "Nobody knows what came of it." },
}

/** What was said when a proof came is of that day: whether it is in use since then stands above, and is newer. */
const saysOf = (state: Tried["state"], says: string): string => (state === "proven" ? says.split(/(?<=\.) /)[0] : says) || TRIED[state].word

/** Every repair that was begun, by whom, and what came of it. */
export function Tries({ of, deeds, titleOf }: { of: Whole; deeds: Deeds; titleOf: TitleOf }) {
  if (!of.goals.length) return null
  return (
    <Section title="The repair" says={of.goals.length > 1 ? `Tried ${of.goals.length} times` : undefined}>
      <RowList label="The repair">
        {[...of.goals].reverse().map(({ goal, alone, by, at, ended, state, says }, i) => (
          <Row
            key={goal ?? `${at}-${i}`}
            lead={<StateMark of={TRIED[state].mark} quiet />}
            title={state === "refused" ? (alone ? "It could not begin by itself" : `${by} wanted to start it`) : alone ? "It began by itself" : `${by} started it`}
            says={saysOf(state, plain(says, titleOf))}
            end={<When at={ended ?? at} />}
            onOpen={goal ? () => deeds.goal(goal) : undefined}
          />
        ))}
      </RowList>
    </Section>
  )
}

type Verdict = "better" | "same" | "worse" | "mixed" | "too_early"
const VERDICT: Record<Verdict, { mark: State; word: string }> = {
  better: { mark: "done", word: "Better" },
  same: { mark: "todo", word: "The same as before" },
  worse: { mark: "wrong", word: "Worse than before" },
  mixed: { mark: "in_review", word: "Better in one way, worse in another" },
  too_early: { mark: "watching", word: "Too early to say" },
}
const CAME = /^It came back one time\.$/
const NUMBERS = /^(Before|Since then): (.+)$/

/** Whether it helped: before and now where something was counted, what is proven, and what else changed in that time. */
export function Helped({ of, titleOf }: { of: Whole; titleOf: TitleOf }) {
  const { id, project, proof, state, cameBack } = of.improvement
  const got = useRead("improvements.verdict", { project, improvement: id })
  const data = got.data
  if (!data?.verdict && !proof) return null
  const lines = (data?.lines ?? [proof!.says]).map((line) => plain(line, titleOf)).filter(Boolean)
  const counted = lines.flatMap((line) => {
    const [, when, what] = NUMBERS.exec(line) ?? []
    return when && what ? [{ when: when === "Before" ? "Before" : "Now", what }] : []
  })
  // It came back, so it is not too early any more: this repair did not hold.
  const again = cameBack > 0 && (state === "new" || state === "ready" || state === "working")
  const verdict = again ? { mark: "wrong" as const, word: "Not for good. It came back" } : data?.verdict ? VERDICT[data.verdict] : null
  return (
    <Section title="Did it help?">
      {verdict ? (
        <p className="improve-verdict">
          <StateWord of={verdict.mark} says={verdict.word} />
        </p>
      ) : null}
      {counted.length ? (
        <dl className="improve-counted">
          {counted.map(({ when, what }) => (
            <div key={when}>
              <dt>{when}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {lines
        .filter((line) => !NUMBERS.test(line) && !(again && CAME.test(line)))
        .map((line) => (
          <p key={line} className="improve-text">
            {line}
          </p>
        ))}
      {proof?.points.length ? (
        <ul className="improve-points" aria-label="What was agreed">
          {proof.points.map(({ what, proven }, i) => (
            <li key={i}>
              <StateMark of={proven ? "done" : "wrong"} />
              <span>{what}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {data?.besides.length ? (
        <>
          <p className="improve-text">This changed as well in that time, so it may not be the repair alone:</p>
          <ul className="improve-names">
            {data.besides.map((each) => (
              <li key={each}>{plain(each, titleOf)}</li>
            ))}
          </ul>
        </>
      ) : null}
    </Section>
  )
}

/** So many of the newest show at first. */
const FIRST = 8

/** Everything that happened, the oldest first, as a person tells it. */
export function Went({ of, titleOf }: { of: Whole; titleOf: TitleOf }) {
  const [all, setAll] = useState(false)
  const events = of.events.map((event) => ({ ...event, says: plain(event.says, titleOf) })).filter(({ says }, i, all) => says && !all[i + 1]?.says.startsWith(`${says.replace(/\.$/, "")}, so `))
  const shown = all ? events : events.slice(-FIRST)
  if (!events.length) return null
  return (
    <Section title="How it went">
      {events.length > shown.length ? (
        <Button kind="link" onPress={() => setAll(true)}>
          Show {events.length - shown.length} from before
        </Button>
      ) : null}
      <ol className="improve-went">
        {shown.map(({ at, by, says }, i) => (
          <li key={`${at}-${i}`}>
            <span>
              <span dir="auto">{says}</span>
              <span className="improve-quiet">{doneBy(by)}</span>
            </span>
            <When at={at} />
          </li>
        ))}
      </ol>
    </Section>
  )
}
