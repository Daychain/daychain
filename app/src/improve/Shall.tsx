// The one question that waits: whether an improvement begins now. It shows what the yes rests on, and the yes counts for
// exactly these words.

import { useMemo } from "react"
import { useRead } from "../calls"
import { Head } from "../ask/Head"
import { Button, Buttons } from "../ui/Button"
import { SAY, inWords } from "../words"
import type { Deeds } from "./deeds"
import type { Improvement, Report } from "./words"
import "../styles/ask.css"

/** "Anna and Ben", "Anna, Ben and two from outside": whose reports they are. */
export function whose(reports: readonly Pick<Report, "by" | "source">[]): string {
  const names = [...new Set(reports.filter(({ by }) => by.kind === "person").map(({ by }) => (by.through ? `${by.through} for ${by.name}` : by.name)))]
  const others = (which: (report: Pick<Report, "by" | "source">) => boolean, one: string, many: string): string => {
    const count = reports.filter(which).length
    return count === 0 ? "" : count === 1 ? one : `${inWords(count).toLowerCase()} ${many}`
  }
  const all = [...names.slice(0, 3), names.length > 3 ? `${names.length - 3} more people` : "", others(({ by }) => by.kind === "factory", "the factory itself", "of the factory itself"), others(({ by }) => by.kind === "outside" || by.kind === "program", "one from outside", "from outside")].filter(Boolean)
  return all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : (all[0] ?? "")
}

export function Shall({ of, deeds }: { of: Improvement; deeds: Deeds }) {
  const page = useRead("improvements.get", { project: of.project, improvement: of.id })
  // The question is about the words of `of`. When the page has newer ones, those are what a yes would count for.
  const one = page.data?.improvement.state === of.state ? page.data.improvement : of
  const from = useMemo(() => (page.data ? whose(page.data.reports) : ""), [page.data])
  const { can, off, busy } = deeds
  return (
    <article className="ask improve-shall" aria-label="A question about an improvement">
      <Head mark="waiting" says="Quin asks" goal={null} />
      <h3>
        Shall <bdi>“{one.title}”</bdi> be {one.kind === "wish" ? "made" : "repaired"} now?
      </h3>
      {one.sentence ? <p className="ask-why">{one.sentence}</p> : null}
      {from ? (
        <p className="ask-goes">
          It was said {one.times === 1 ? "once" : `${one.times} times`}, by {from}.{" "}
          <Button kind="link" onPress={() => deeds.see(one)}>
            Read it
          </Button>
        </p>
      ) : null}
      {can.start ? (
        <Buttons>
          <Button kind="answer" busy={busy === "improvements.start"} off={off} onPress={() => void deeds.start(one)}>
            Yes, begin
          </Button>
          {can.later ? (
            <Button busy={busy === "improvements.later"} off={off} onPress={() => void deeds.later(one)} tip="It rests for a week, and no other one is asked about for a day.">
              {SAY.notNow}
            </Button>
          ) : null}
        </Buttons>
      ) : (
        <p className="ask-goes">Somebody who may change things here answers this.</p>
      )}
    </article>
  )
}
