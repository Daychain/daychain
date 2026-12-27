// Every version of the factory, the newest first. Going back over several of them is one change, and it can be taken back
// like any other: nothing is lost by it.

import { useState } from "react"
import { Side } from "../connect/Side"
import { Reading } from "../goal/Reading"
import { useNow } from "../format"
import { useAround } from "../settings/around"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Row, RowList } from "../ui/Row"
import { Tag } from "../ui/Tag"
import { sayWhen, When } from "../ui/When"
import { closeSheet, openSheet } from "./asked"
import { Differs, Sentences, toldOf } from "./Differs"
import { useKept } from "./kept"
import { useShape } from "./shape"
import { sentences } from "./way"
import { headOf, useVersions, type Version } from "./history"

/** So many the factory keeps. */
const KEPT = 40

export function Versions({ at, about }: { at?: string; about?: string }) {
  const { list } = useVersions()
  const [all, setAll] = useState(!about)
  const items = list.data?.items ?? []
  const one = at ? items.find(({ id }) => id === at) : undefined
  const mine = all ? items : items.filter(({ says }) => says.some((line) => line.includes(about!)))
  const now = useNow()
  const box = useKept<HTMLDivElement>(one?.id)
  return (
    <Side open onClose={closeSheet} title="Earlier versions" foot={one ? <Foot key={one.id} of={one} since={items.slice(0, items.indexOf(one))} /> : undefined}>
      <div ref={box} className="how-versions">
        {one ? (
          <div className="how-one">
            <Button kind="link" onPress={() => openSheet({ is: "versions", about })}>
              All versions
            </Button>
            <p className="how-says">
              <When at={one.at} withTime />. {one.now ? "The factory is like this now." : one.counted ? "The team worked by it." : "It never counted. It waited for a yes, or something was wrong with it."}
            </p>
            <Sentences of={toldOf(one.says).open} />
          </div>
        ) : (
          <Reading inside got={list} shape="list" what="The earlier versions" works="The factory goes on as it is now.">
            {() => (
              <>
                <p className="how-says">Each change of the steps, the colleagues, the skills or the settings is one version. Rules and lessons are not among them: each of those has its own.</p>
                {mine.length ? (
                  <RowList label="Earlier versions">
                    {mine.map((version) => {
                      const { title, more } = headOf(version)
                      return <Row key={version.id} title={toldOf([title]).open[0]?.says ?? title} says={sentences(more > 0 && `And ${more === 1 ? "one more thing" : `${more} more things`}`, !version.counted && "It never counted", sayWhen(version.at, now))} end={version.now ? <Tag>Now</Tag> : undefined} onOpen={() => openSheet({ is: "versions", at: version.id, about })} />
                    })}
                  </RowList>
                ) : (
                  <p>Nothing was changed yet since this factory began.</p>
                )}
                {!all ? (
                  <Button kind="link" onPress={() => setAll(true)}>
                    Show all versions
                  </Button>
                ) : null}
              </>
            )}
          </Reading>
        )}
        {one || items.length < KEPT ? null : <p className="how-says">Those before are not kept any more.</p>}
      </div>
    </Side>
  )
}

/** `since`: every change after this one, the newest first. */
function Foot({ of, since }: { of: Version; since: readonly Version[] }) {
  const { project } = useAround()
  const back = useShape("history.back")
  if (!back.drawn || of.now) return null
  return (
    <div className="how-foot">
      <Differs of={back} yes="Go back to it" says="going back" title="What would be different from now" instead={<Undone of={since.filter(({ counted }) => counted)} />} onNever={back.drop} onDone={() => (say("The factory is as it was then. The version from before is kept too"), openSheet({ is: "versions" }))} />
      {back.is === "shown" || back.now.is === "asks" ? null : (
        <Buttons>
          <Button busy={back.is === "looking"} off={of.counted ? back.off : !since.length ? "It waits for a yes. That is given where it was asked." : "It never counted, so there is nothing to go back to."} onPress={() => void back.look({ ...(project ? { project: project.id } : {}), version: of.id })}>
            Show me what would be different
          </Button>
        </Buttons>
      )}
    </div>
  )
}

/** The factory only says to which moment it goes back. What that takes back is every change since then. */
function Undone({ of }: { of: readonly Version[] }) {
  return (
    <>
      {of.length ? (
        <>
          <p>This was changed since then, and no longer holds:</p>
          <ul className="how-list">
            {of.map((version) => (
              <li key={version.id}>{toldOf([headOf(version).title]).open[0]?.says}</li>
            ))}
          </ul>
        </>
      ) : null}
      <p>Rules, lessons and the work itself stay as they are.</p>
    </>
  )
}
