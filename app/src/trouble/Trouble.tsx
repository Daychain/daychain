import { useMemo } from "react"
import { callsOf, detailsOf as failedDetails, useList, useRead, wordsOf } from "../calls"
import { useName } from "../ask/name"
import { useFactory } from "../here"
import { Empty } from "../ui/Empty"
import { Loading } from "../ui/Loading"
import { LastHeard, TroubleCard } from "../ui/Trouble"
import { Away } from "./Away"
import { useFix, type Ways } from "./useFix"
import { detailsOf, projectOf, tell, worstFirst, type Trouble as Wrong } from "./words"
import "../styles/trouble.css"

const NOTHING = {} as const
const PAGE = { limit: 200 } as const

/**
 * What the projects of this factory are called. While the engine of one is silent the overview has only its id for it, and
 * that is just when something is wrong. The list of projects knows the name also then.
 */
export function useNames(): ReadonlyMap<string, string> {
  const { data } = useRead("factory.status", NOTHING)
  const nameless = !!data?.projects.some(({ id, name }) => id === name)
  const [all] = useList("projects.list", nameless ? PAGE : null)
  return useMemo(() => new Map([...(data?.projects ?? []), ...(all.data?.items ?? [])].filter(({ id, name }) => id !== name).map(({ id, name }) => [id, name])), [data, all.data])
}

/** One trouble in full: what still works, what we do, what you can do, and one button. */
export function Trouble({ of, ways, inside = true }: { of: Wrong; ways?: Ways; inside?: boolean }) {
  const { title, works, we, you, fix, mark } = tell(of, useNames())
  const { button, went } = useFix(fix, ways)
  return <TroubleCard mark={mark} title={title} works={works} we={went || we} you={you} fix={{ name: button.name, run: () => !button.busy && button.run() }} details={detailsOf(of)} inside={inside} />
}

/** Everything that is wrong at this factory, or with one project. The worst comes first. `among`: others stand beside it, so that nothing is wrong is only a line. */
export function Troubles({ project, ways, among }: { project?: string; ways?: Ways; among?: boolean }) {
  const factory = useFactory()
  const name = useName()
  const [got] = useList("trouble.list", PAGE)
  if (got.is === "loading") return <Loading shape="list" what="What is wrong" />
  if (got.is === "failed") {
    if (got.why.code === "away") return <Away inside={among} />
    const { what, now } = wordsOf(got.why, name)
    return <TroubleCard title="We could not find out what is wrong" works="What stands on the other pages. This says nothing about the work." we="We ask again by ourselves as soon as something changes." you={[what, now].filter(Boolean).join(" ")} onRetry={() => callsOf(factory).tryNow()} details={failedDetails(got.why)} inside={among} />
  }
  const all = worstFirst(got.data.items.filter((each) => project === undefined || projectOf(each) === project))
  return (
    <>
      {got.is === "old" ? <LastHeard at={got.at} /> : null}
      {all.length ? (
        <div className="troubles">
          {all.map((each) => (
            <Trouble key={each.id} of={each} ways={ways} />
          ))}
        </div>
      ) : got.is === "there" && among ? (
        <p className="trouble-none">Nothing is wrong here.</p>
      ) : got.is === "there" ? (
        <Empty title="Nothing is wrong">When something does not work, it stands here: what still works, what we do about it, and what you can do.</Empty>
      ) : null}
    </>
  )
}
