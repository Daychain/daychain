// What came in and what went out: every issue that is known here, the improvement it belongs to, and those where the factory
// stopped writing because somebody changed its note.

import { useMemo, useState } from "react"
import { useCan, useList } from "../calls"
import { useNow } from "../format"
import { Unread } from "../people/Unread"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { Tag } from "../ui/Tag"
import { useDeeds } from "./deeds"
import type { Tracker } from "./GitHub"
import { ENOUGH, useImprovements } from "./read"
import { plain } from "./said"
import { MARK, stands } from "./words"

type Which = "all" | "open" | "closed"
const PART = 50

export function Issues({ project, of }: { project: string; of: Tracker }) {
  const [which, setWhich] = useState<Which>("all")
  const [list, readMore] = useList("issues.list", { project, limit: PART, ...(which === "all" ? {} : { state: which }) })
  const all = useImprovements(project, {})
  const byId = useMemo(() => new Map((all.data?.items ?? []).map((one) => [one.id, one])), [all.data])
  const deeds = useDeeds(project, (id) => byId.get(id)?.title)
  const now = useNow()
  const mayWrite = useCan("issues.write_again", project)
  const items = list.data?.items ?? []
  // Before the improvements are here, nothing is known of what an issue became. They come in parts, and one can be in the last.
  const there = !!list.data && (all.is === "failed" || (!!all.data && (!all.data.more || all.data.items.length >= ENOUGH || items.every(({ improvement }) => !improvement || byId.has(improvement)))))
  const again = async (issue: number): Promise<void> => {
    const end = await deeds.run("issues.write_again", { project, issue }, { says: "that it may write there again" })
    if (end && "data" in end) say(`The note under issue ${issue} is written again`)
  }
  if (!of.known && !items.length)
    return (
      <Section title="What came in, and what went out">
        <p className="improve-text">{of.reads ? "No issue came in yet." : "Nothing yet. It begins when you switch something on."}</p>
      </Section>
    )
  return (
    <>
      {of.notes.length ? (
        <Section title="Look at these" says="Somebody on GitHub did something about our note.">
          <ul className="improve-left">
            {of.notes.map(({ issue, url, stopped, says }) => (
              <li key={issue}>
                <a className="text-button" href={/^https:\/\//.test(url) ? url : undefined} target="_blank" rel="noreferrer">
                  Issue #{issue}
                </a>
                <span>{plain(says)}</span>
                {stopped && (mayWrite === "yes" || mayWrite === "away") ? (
                  <Button off={deeds.off} busy={deeds.busy === "issues.write_again"} onPress={() => void again(issue)}>
                    Write our note again
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <Section title="What came in, and what went out" says={`${of.known} ${of.known === 1 ? "issue" : "issues"} known here`}>
        <Segments<Which>
          label="Which issues show"
          of={[
            { id: "all", name: "All" },
            { id: "open", name: "Open" },
            { id: "closed", name: "Closed" },
          ]}
          value={which}
          onChoose={setWhich}
        />
        {items.length && there ? (
          <div className="improve-issues">
            <RowList label="Issues">
              {items.map(({ number, improvement, open, ours, comment, says }) => {
                const one = improvement ? byId.get(improvement) : undefined
                return (
                  <Row
                    key={number}
                    lead={<StateMark of={one ? MARK[one.state] : "todo"} quiet />}
                    title={<bdi>{one?.title ?? `Issue ${number}`}</bdi>}
                    says={says ? plain(says) : one ? stands(one, now) : improvement ? undefined : "It has no improvement here yet"}
                    end={
                      <>
                        {ours ? <Tag>Written by us</Tag> : null}
                        {comment ? <span>Has our note</span> : null}
                        <span>#{number}</span>
                        <span>{open ? "Open" : "Closed"}</span>
                      </>
                    }
                    onOpen={improvement ? () => deeds.see({ id: improvement }) : undefined}
                  />
                )
              })}
            </RowList>
            {list.data?.more ? (
              <Button kind="link" onPress={readMore}>
                Show more
              </Button>
            ) : null}
          </div>
        ) : list.is === "loading" || (items.length && !there) ? (
          <Loading shape="list" what="The issues" />
        ) : list.is === "failed" ? (
          <Unread title="The issues could not be read" why={list.why} holds="The improvements that came of them." />
        ) : (
          <p className="improve-text">{which === "open" ? "None of them is open." : "None of them is closed."}</p>
        )}
      </Section>
    </>
  )
}
