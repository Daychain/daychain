// The ways in that were made and not used yet. What is over is folded away.

import { IconLink, IconTicket } from "@tabler/icons-react"
import { useName } from "../ask/name"
import { offWhileAway, useCan, useChange, useRead } from "../calls"
import { useNow } from "../format"
import { useWhy, Wrong } from "../start/Shape"
import { Button, Buttons } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { Icon } from "../ui/Icon"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { sayWhen, When } from "../ui/When"
import { forWhom, isDevice, type Invite } from "./team"
import { Unread } from "./Unread"
import { PAGE, useWhole } from "./whole"

const END: Partial<Record<Invite["state"], string>> = { used: "It was used", ended: "Nobody used it in time", withdrawn: "It was taken back" }

export function Invites({ owner }: { owner: boolean }) {
  const now = useNow()
  const list = useWhole("invites.list", PAGE)
  const all = list.data?.items ?? []
  // The factory says that one ended only when somebody asks for it, and the clock here is as good.
  const open = all.filter(({ state, ends }) => state === "waits-for-owner" || (state === "open" && ends > now))
  const over = all.filter((invite) => !open.includes(invite))
  if (list.is === "failed") return <Unread title="The invitations could not be read" why={list.why} holds="The ways in that you gave to somebody still work." />
  if (!all.length) return null
  return (
    <>
      {open.length ? (
        <Section title="On their way in">
          <RowList label="Invitations">
            {open.map((invite) => (invite.state === "waits-for-owner" && owner ? <Waits key={invite.id} invite={invite} /> : <Open key={invite.id} invite={invite} />))}
          </RowList>
        </Section>
      ) : null}
      {over.length ? (
        <Fold name="Earlier invitations">
          <RowList label="Earlier invitations">
            {over.slice(0, 50).map((invite) => (
              <Row key={invite.id} title={forWhom(invite)} says={`${END[invite.state] ?? "Nobody used it in time"}. From ${invite.by.name}`} end={<When at={invite.ends} />} />
            ))}
          </RowList>
        </Fold>
      ) : null}
    </>
  )
}

function useTakeBack(invite: Invite) {
  const back = useChange("invites.withdraw")
  return { busy: back.busy, why: useWhy(back.now), go: () => void back.send({ invite: invite.id }, { says: "taking it back" }) }
}

function Open({ invite }: { invite: Invite }) {
  const name = useName()
  const now = useNow()
  const can = useCan("invites.withdraw")
  const { busy, why, go } = useTakeBack(invite)
  const until = sayWhen(invite.ends, now)
  // A day that is to come has no word like Yesterday, so the time says it as long as it is today.
  const says = `${invite.form === "link" ? "A link" : "A code"} from ${invite.by.name}. It works once, until ${until}.`
  return (
    <Row
      lead={<Icon of={invite.form === "link" ? IconLink : IconTicket} />}
      title={forWhom(invite)}
      says={why ? `${why.what} ${why.now}` : says}
      act={
        can === "yes" || can === "away" ? (
          <Button busy={busy} off={can === "away" ? offWhileAway(name) : undefined} onPress={go}>
            Take it back<span className="sr-only">: {forWhom(invite)}</span>
          </Button>
        ) : undefined
      }
    />
  )
}

/** Somebody opened a link that makes them an owner. The factory lets that device in only after a yes from here. */
function Waits({ invite }: { invite: Invite }) {
  const device = useRead("invites.waiting", { invite: invite.id })
  const approve = useChange("invites.approve")
  const why = useWhy(approve.now)
  const back = useTakeBack(invite)
  const wrong = why ?? back.why
  return (
    <li className="people-waits">
      <p>
        <b>{device.data ? `${device.data.device} wants to come in` : "Somebody wants to come in"}</b>
        <span>{isDevice(invite) ? "It would be one more device of yours." : `${forWhom(invite)}. Owners decide everything, so ask them if this is their device.`}</span>
      </p>
      {wrong ? <Wrong what={wrong.what} now={wrong.now} /> : null}
      <Buttons>
        <Button kind="answer" busy={approve.busy} onPress={() => void approve.send({ invite: invite.id }, { says: "your yes" })}>
          Let them in
        </Button>
        <Button busy={back.busy} onPress={back.go}>
          Do not let them in
        </Button>
      </Buttons>
    </li>
  )
}
