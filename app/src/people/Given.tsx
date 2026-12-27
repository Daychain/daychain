// A way in, once it is made: the link or the code, how it is used, and whether it was used. It stands here this one time,
// because the factory keeps only what it needs to know it again.

import { IconCopy } from "@tabler/icons-react"
import { useMemo } from "react"
import { copy } from "../actions"
import { useChange, useRead, type Output } from "../calls"
import { useNow } from "../format"
import { useFactory } from "../here"
import { Goes, useWhy, Wrong } from "../start/Shape"
import { isNear, THIS, whereIs } from "../start/where"
import { Button, Buttons } from "../ui/Button"
import { StateMark } from "../ui/StateMark"
import { sayWhen } from "../ui/When"
import { useLooking } from "./look"
import { onlyHere } from "./lines"
import { pathOf, qrOf } from "./qr"
import { PAGE, useWhole } from "./whole"

export type Made = Output<"invites.create">

/** Where the factory can be reached from another device. Null when nobody knows of such a place. */
export function useAddress(): { address: string | null; known: boolean } {
  const factory = useFactory()
  const me = useRead("me.get", {})
  // Only an owner may read how the factory is set up. For everybody else the address in this window has to do.
  const settings = useRead("factory.settings", me.data?.person.role === "owner" ? {} : null)
  const own = settings.data?.address ?? null
  const seen = factory.seat.get().where
  const here = !isNear(factory) && !seen.includes("@") && !onlyHere(seen) ? `${typeof location !== "undefined" && location.host === seen ? location.protocol : "https:"}//${seen}` : null
  return { address: own ?? here, known: settings.is !== "loading" || me.data?.person.role !== "owner" }
}

/** A picture that the camera of a phone reads. Black on white in both looks: many cameras read nothing else. */
export function Picture({ of, label }: { of: string; label: string }) {
  const cells = useMemo(() => qrOf(of), [of])
  if (!cells) return null
  const size = cells.length + 8
  return (
    <svg className="people-qr" role="img" aria-label={label} viewBox={`-4 -4 ${size} ${size}`} shapeRendering="crispEdges">
      <path d={pathOf(cells)} />
    </svg>
  )
}

type Props = {
  made: Made
  /** Who comes in with it: "Olaf", "Your phone". */
  who: string
  /** A picture for a camera beside the words. */
  picture?: boolean
  onAgain: () => void
  onClose: () => void
}

export function Given({ made, who, picture = false, onAgain, onClose }: Props) {
  const factory = useFactory()
  const now = useNow()
  const { address } = useAddress()
  const { invite, code, link } = made
  const list = useWhole("invites.list", PAGE)
  const state = list.data?.items.find(({ id }) => id === invite.id)?.state ?? invite.state
  const over = state === "ended" || (state === "open" && invite.ends <= now)
  const waits = state === "open" && !over
  useLooking(waits, "invites")
  const back = useChange("invites.withdraw")
  const why = useWhy(back.now)
  const shown = link ?? code
  const place = address ?? whereIs(factory)

  if (state === "used" || state === "waits-for-owner")
    return (
      <div className="people-given">
        <p className="people-news" role="status">
          <StateMark of={state === "used" ? "done" : "waiting"} quiet />
          <span>
            <b>{state === "used" ? `${who} is in.` : `${who} opened the link.`}</b> {state === "used" ? "The way in is closed again." : "An owner is let in only after your yes. It waits in the list."}
          </span>
        </p>
        <Buttons>
          <Button kind="main" onPress={onClose}>
            Done
          </Button>
        </Buttons>
      </div>
    )
  if (over || state === "withdrawn")
    return (
      <div className="people-given">
        <p>{over ? "Nobody used it in time, so it does not work any more." : "It was taken back, and does not work any more."}</p>
        <Buttons>
          <Button kind="main" onPress={onAgain}>
            Make a new one
          </Button>
          <Button onPress={onClose}>Close</Button>
        </Buttons>
      </div>
    )
  return (
    <div className="people-given">
      {!shown ? (
        <p>
          <b>{invite.form === "link" ? "The link" : "The code"} was shown where you said yes, and only there.</b> If you do not have it any more, take it back and make a new one.
        </p>
      ) : link ? (
        <>
          {picture ? <Picture of={link} label="The link as a picture for a camera" /> : null}
          <p>{picture ? "Point the camera of the phone at this. Or send yourself the link." : `Send this link to ${who} where only the two of you can read it.`}</p>
          <p className="people-once people-link">{link}</p>
        </>
      ) : (
        <>
          {picture && address ? <Picture of={address} label="The address of the factory as a picture for a camera" /> : null}
          <p>
            {picture && address ? "Point the camera of the phone at this. When it asks, choose “I have a link or a code” and type:" : address ? <>On the other device, open <b className="people-place">{place}</b>, choose “I have a link or a code” and type:</> : `This factory only answers on ${THIS} so far. Open it here in another browser, or type this code in the Daychain app:`}
          </p>
          <p className="people-once people-code">{code}</p>
        </>
      )}
      <Goes>
        Waiting for {who === "Your phone" ? "your phone" : who}. It works once, until {sayWhen(invite.ends, now)}.
      </Goes>
      {why ? <Wrong what={why.what} now={why.now} /> : null}
      <Buttons aside={<Button onPress={onClose}>Close</Button>}>
        {shown ? (
          <Button kind="main" icon={IconCopy} onPress={() => void copy(shown, link ? "The link" : "The code")}>
            {link ? "Copy the link" : "Copy the code"}
          </Button>
        ) : null}
        <Button busy={back.busy} onPress={() => void back.send({ invite: invite.id }, { says: "taking it back" }).then((end) => void (!shown && end.is === "done" && onAgain()))}>
          {shown ? "Take it back" : "Take it back and make a new one"}
        </Button>
      </Buttons>
    </div>
  )
}
