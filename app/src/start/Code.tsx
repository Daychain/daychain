// A link or a code from somebody. What it is for is shown before it is used, because it works once. The code goes to the
// factory that these pages come from, and to no other: a page cannot reach another one. For that there is the desktop app,
// or the address itself.

import { useState } from "react"
import { useCalls, wordsOf, type Output, type Problem } from "../calls"
import { useFactory } from "../here"
import { useName } from "../ask/name"
import { openPage } from "../ask/confirm"
import { Button } from "../ui/Button"
import { Facts } from "../ui/Facts"
import { Field } from "../ui/Field"
import { When } from "../ui/When"
import { SAY } from "../words"
import { Wrong } from "./Shape"
import { readTyped } from "./typed"

type Invite = Output<"invites.look">

/** The factory says best what the matter is with a code: used, over, or wrong for the fifth time. */
const aboutCode = (why: Problem, place: string): { what: string; now?: string } => (["wrong", "settled", "not-now", "slow-down"].includes(why.code) ? { what: why.detail || "This code does not work." } : wordsOf(why, place))

export function Code({ onClose }: { onClose: () => void }) {
  const factory = useFactory()
  const calls = useCalls()
  const [typed, setTyped] = useState("")
  const [name, setName] = useState("")
  const [invite, setInvite] = useState<{ code: string; what: Invite } | null>(null)
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<{ what: string; now?: string } | null>(null)
  const read = readTyped(typed, location.origin)
  const place = useName()

  const look = async (): Promise<void> => {
    if (busy || !read) return
    if (read.is === "elsewhere") return openPage(read.url)
    if (read.is === "own") {
      // The way in is read once, when the page opens.
      location.assign(read.url)
      return location.reload()
    }
    setBusy(true)
    setWrong(null)
    if (read.is === "token") {
      const failed = await factory.signIn(read.token)
      if (failed) setWrong(failed.status === 401 ? { what: "This token is not valid." } : { what: failed.error })
    } else if (read.old) {
      const claimed = await factory.api.pairClaim(read.code, "Browser")
      const failed = claimed.ok ? await factory.signIn(claimed.data.token) : claimed
      if (failed) setWrong({ what: "This code does not work.", now: "It works once, and only for a few minutes. Ask for a new one." })
    } else {
      const answer = await calls.ask("invites.look", { code: read.code })
      if (answer.got === "data") setInvite({ code: read.code, what: answer.data })
      else setWrong(answer.got === "problem" ? aboutCode(answer.problem, place) : { what: "The factory does not answer.", now: "The code was not used. Try it again in a moment." })
    }
    setBusy(false)
  }
  const join = async (): Promise<void> => {
    if (busy || !invite) return
    setBusy(true)
    setWrong(null)
    const heard = await calls.change("invites.accept", { code: invite.code, name: name.trim() || "Browser" }, { says: "your code" })
    const sent = heard.got === "unsure" ? await heard.end : heard
    if (sent.got === "data") {
      const failed = await factory.signIn(sent.data.token)
      if (failed) setWrong({ what: "The code was right, and signing in did not work.", now: failed.error })
    } else if (sent.got === "ask") setWrong({ what: "An owner has to let this device in first.", now: "Ask them, and then use the same link again." })
    else setWrong(sent.got === "job" ? { what: "This did not work." } : aboutCode(sent.why, place))
    setBusy(false)
  }

  if (invite)
    return (
      <>
        <h1>{invite.what.factory} lets you in</h1>
        <p className="start-says">Look whether this is what you expected. The code works once.</p>
        <Facts
          of={[
            ["Factory", invite.what.factory],
            ["From", invite.what.by],
            ["For", invite.what.for],
            ["Good until", <When at={invite.what.ends} withTime />],
          ]}
        />
        <div className="start-field">
          <Field label="What is this device called?" value={name} onChange={setName} example="Phone" says="So that you know it again when you want to sign it out." onEnter={() => void join()} />
        </div>
        {wrong ? <Wrong {...wrong} /> : null}
        <div className="start-ways">
          <Button kind="main" busy={busy} onPress={() => void join()}>
            Go in
          </Button>
          <Button kind="bare" onPress={() => setInvite(null)}>
            {SAY.neverMind}
          </Button>
        </div>
      </>
    )
  return (
    <>
      <h1>A link or a code</h1>
      <p className="start-says">Somebody who has a factory can let you in. Paste what they sent you.</p>
      <div className="start-field">
        <Field label="The link, the code or a token" value={typed} onChange={(next) => (setTyped(next), setWrong(null))} example="ABCD-EFGH-JKLM" onEnter={() => void look()} wrong={typed.trim().length > 7 && !read ? "This is no link, code or token. A link begins with https://, and a code has eight or twelve letters and digits." : undefined} />
      </div>
      {read?.is === "elsewhere" ? <p className="start-quiet">This leads to {read.host}. It opens in a window of its own, because a page can only talk to the factory that it comes from.</p> : null}
      {wrong ? <Wrong {...wrong} /> : null}
      <div className="start-ways">
        <Button kind="main" busy={busy} off={read ? undefined : "Paste the link or the code first."} onPress={() => void look()}>
          {read?.is === "elsewhere" ? `Open ${read.host}` : "Look at it"}
        </Button>
        <Button kind="bare" onPress={onClose}>
          Back
        </Button>
      </div>
    </>
  )
}
