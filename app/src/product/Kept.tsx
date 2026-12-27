// What customers entered, and the copies of it. One that nobody opened is only a hope, so each says whether it was opened, and
// one that lies on the same computer says that too.

import { IconDots } from "@tabler/icons-react"
import { useState } from "react"
import { useAll } from "../connect/use"
import { useNow } from "../format"
import { Unread } from "../people/Unread"
import { sizeOf } from "../start/folder"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { LastHeard } from "../ui/Trouble"
import { Became } from "./Became"
import { useAct } from "./read"
import { Steps } from "./Steps"
import { Sure } from "./Sure"
import { COPY_WHY, copyState, moment, type DataCopy, type LivePlace } from "./words"

export function Kept({ project, place }: { project: string; place: LivePlace }) {
  const now = useNow()
  const { list } = useAll("copies.list", { project, place: place.id }, project)
  const make = useAct("copies.create", project)
  const check = useAct("copies.check", project)
  const restore = useAct("copies.restore", project)
  const [back, setBack] = useState<DataCopy | null>(null)
  const [asked, setAsked] = useState(false)
  if (list.is === "loading") return <Loading shape="list" what="The copies" />
  if (list.is === "failed") return <Unread title="The copies could not be read" why={list.why} holds="The data itself. Nothing about it changed." />
  const copies = [...list.data.items].sort((a, b) => b.at - a.at)
  const here = copies.length > 0 && copies.every(({ onlyHere }) => onlyHere)
  const doing = check.now.is === "works" ? check.now.job : make.now.is === "works" ? make.now.job : null
  const menu = (copy: DataCopy): MenuItem[] => [
    ...(check.drawn ? [{ id: "check", label: "Open it to see that it is whole", says: "Beside your product. That goes on.", disabled: check.off !== undefined || check.busy, onSelect: () => void check.send({ project, place: place.id, copy: copy.id }, { says: "opening the copy" }).then(({ is }) => is === "done" && say("The copy was opened, and counted")) }] : []),
    ...(restore.drawn ? [{ id: "back", label: "Put it in the place of the data…", disabled: restore.off !== undefined || copy.checked?.ok === false, onSelect: () => (setBack(copy), setAsked(true)) }] : []),
  ]
  return (
    <Section
      title="Copies of what customers entered"
      says={copies.length ? undefined : "There is none yet."}
      act={
        make.drawn ? (
          <Button kind="bare" busy={make.busy} off={make.off} onPress={() => void make.send({ project, place: place.id }, { says: "making a copy" }).then(({ is }) => is === "done" && say("A copy was made"))}>
            Make one now
          </Button>
        ) : null
      }
    >
      {list.is === "old" ? <LastHeard at={list.at} /> : null}
      {here ? (
        <p className="product-note">
          <StateMark of="stuck" quiet />
          <span>All of them lie on the same computer as your product. When it is lost, they are too.</span>
        </p>
      ) : null}
      {doing ? <Steps job={doing} title={check.now.is === "works" ? "The copy is opened" : "A copy is made"} /> : null}
      {copies.length ? (
        <RowList label="Copies">
          {copies.map((copy) => {
            const stand = copyState({ checked: copy.checked?.ok, wrong: copy.checked?.ok === false })
            const items = menu(copy)
            return (
              <Row
                key={copy.id}
                lead={<StateMark of={stand.mark} quiet />}
                title={moment(copy.at, now).replace(/^./, (letter) => letter.toUpperCase())}
                says={[COPY_WHY[copy.why], `${stand.word}${copy.checked?.says ? `: ${copy.checked.says}` : ""}`].join(" · ")}
                end={sizeOf(copy.bytes)}
                act={
                  items.length ? (
                    <MenuButton label={`What to do with the copy of ${moment(copy.at, now)}`} title="What to do with it" items={items} placement="bottom-end">
                      <Icon of={IconDots} />
                    </MenuButton>
                  ) : null
                }
              />
            )
          })}
        </RowList>
      ) : (
        <p className="product-quiet">One is made before every new version, and one every day.</p>
      )}
      <Became of={make.now.is === "works" ? { is: "idle" } : make.now} />
      <Became of={check.now.is === "works" ? { is: "idle" } : check.now} />
      <Sure
        open={asked}
        onClose={() => setAsked(false)}
        title="Put this copy in the place of the data?"
        name="copies.restore"
        input={back ? { project, place: place.id, copy: back.id } : null}
        of={restore}
        yes="Put it back…"
        says="putting the copy back"
        reason="Why, for the others"
        steps="The copy is put back"
        silent="Your website goes on. Only the factory does not answer at this moment."
        onDone={() => say("Your customers see the data of the copy now")}
      >
        {back ? (
          <p>
            Your customers then see what was there {moment(back.at, now)}. <b>What they entered since then goes away from your site.</b> A copy of it is made first.
          </p>
        ) : null}
      </Sure>
    </Section>
  )
}
