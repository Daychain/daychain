import { useEffect, useState, type ReactNode } from "react"
import { callsOf, wordsOf } from "../calls"
import { useAfter } from "../home/read"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Loading } from "../ui/Loading"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { sayWhen, When } from "../ui/When"
import { dayLabel, useNow } from "../format"
import { SAY } from "../words"
import type { Spot } from "./read"
import { lacks, troubleIn, type Source, type Trouble } from "./lists"

export type Line = {
  key: string
  at: number
  lead: ReactNode
  title: string
  says: ReactNode
  /** What it says as text, for who looks for a word. */
  text: string
  act?: ReactNode
  onOpen?: () => void
  /** You have not seen it yet. */
  fresh?: boolean
}

/** What every part of the page gets. */
export type PartProps = {
  /** Every project, with who you are there. The same list for as long as nothing of it changes. */
  spots: readonly Spot[]
  /** Whether it is known which projects there are. */
  sources: readonly Source[]
  find: string
}

type Props = {
  label: string
  /** In any order. */
  lines: readonly Line[]
  /** Everything these lines come from. What could not be read of it is said, and never looks as if there was nothing. */
  sources: readonly Source[]
  /** Above this moment nothing is missing. */
  back?: number
  /** Whether older ones are at the factory still, and how to get them. */
  more?: boolean
  onMore?: () => void
  /** Only lines with these words. */
  find: string
  empty: { title: string; says: ReactNode; act?: ReactNode }
  /** None of the factories has such a list. */
  cannot: string
}

const STEP = 50
/** What is there after so long is shown, and whoever has not answered yet comes when it comes. */
const PATIENT_MS = 800
/** So often it is read on by itself until the page is full: enough for a few thousand lines of which few are yours. */
const ROUNDS = 25

/** Everything of one kind from all projects, the newest first. */
export function Timeline({ label, lines, sources, back = -Infinity, more = false, onMore, find, empty, cannot }: Props) {
  const [count, setCount] = useState(STEP)
  const [rounds, setRounds] = useState(0)
  const now = useNow()
  const patient = useAfter(PATIENT_MS)
  const words = find.trim().toLowerCase()
  useEffect(() => (setCount(STEP), setRounds(0)), [words])

  const fits = lines.filter((line) => line.at >= back && (!words || `${line.title}\n${line.text}`.toLowerCase().includes(words))).sort((a, b) => b.at - a.at || a.key.localeCompare(b.key))
  const reads = more && fits.length < count && rounds < ROUNDS
  // Few of what is read may be yours, or have the words that somebody looks for. Then it goes on by itself.
  useEffect(() => {
    if (!reads) return
    onMore?.()
    const timer = setTimeout(() => setRounds((was) => was + 1), 400)
    return () => clearTimeout(timer)
  }, [reads, rounds, onMore])

  const loading = sources.filter(({ got }) => got.is === "loading")
  const trouble = troubleIn(sources)
  const waits = loading.length > 0 && (!patient || (!lines.length && !trouble.length))
  if (waits) return <Loading shape="list" what={label} />
  const known = sources.some(({ got }) => got.is === "there")
  const none = sources.length > 0 && sources.every(({ got }) => lacks(got))
  const shown = fits.slice(0, count)
  const when = ({ at }: Line) => <When at={at} withTime={dayLabel(at, now) === "Yesterday"} />
  return (
    <>
      {trouble.map((each) => (
        <Missing key={each.factory.id} of={each} />
      ))}
      {shown.length ? (
        <RowList label={label}>
          {shown.map((line) => (
            <Row
              key={line.key}
              lead={line.lead}
              title={
                line.fresh ? (
                  <>
                    {line.title} <span className="foryou-new">New</span>
                  </>
                ) : (
                  line.title
                )
              }
              says={
                <>
                  {line.says}
                  <span className="foryou-when">
                    {line.says ? " · " : null}
                    {when(line)}
                  </span>
                </>
              }
              end={when(line)}
              act={line.act}
              onOpen={line.onOpen}
            />
          ))}
        </RowList>
      ) : reads || loading.length ? (
        <Loading shape="list" what={label} />
      ) : words ? (
        <p className="foryou-note">Nothing here has these words.</p>
      ) : none ? (
        <p className="foryou-note">{cannot}</p>
      ) : known && !trouble.length ? (
        <Empty title={empty.title} act={empty.act}>
          {empty.says}
        </Empty>
      ) : null}
      {fits.length > count || (more && !reads) ? (
        <div className="buttons foryou-more">
          <Button onPress={() => (setCount(count + STEP), setRounds(0))}>Show older ones</Button>
        </div>
      ) : reads && shown.length ? (
        <p className="foryou-note" role="status">
          Reading older ones…
        </p>
      ) : null}
    </>
  )
}

/** One factory of which this could not be read. `waits`: it is about what waits for you there. */
export function Missing({ of: { factory, name, why, heard }, waits = false }: { of: Trouble; waits?: boolean }) {
  const now = useNow()
  const away = why.code === "away"
  const said = wordsOf(why, name)
  return (
    <p className="foryou-missing" role="status">
      <StateMark of="away" quiet />
      <span>
        <b>{away ? `${name} does not answer.` : `We could not read ${waits ? "what waits" : "this"} at ${name}.`}</b>{" "}
        {heard !== null
          ? `What is from there is as we last heard it, ${sayWhen(heard, now)}.`
          : away
            ? `${waits ? "Something may wait there." : "What is from there is not in this list."} You see it as soon as it answers again.`
            : `${said.what} ${said.now}`.trim()}
      </span>
      <Button kind="bare" onPress={() => callsOf(factory).tryNow()}>
        {SAY.tryAgain}
      </Button>
    </p>
  )
}
