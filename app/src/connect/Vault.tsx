// The page "Vault": which keys are there, who uses each, when it was used last, and what needs a new one. A value is never here:
// not in this page, not in what it asks the factory, and not in what it gets back.

import { IconPlus, IconSearch } from "@tabler/icons-react"
import { useMemo, useState } from "react"
import { useNow } from "../format"
import { useFactory } from "../here"
import { Entries } from "../settings/Entries"
import { useAround } from "../settings/around"
import { Read } from "../settings/Read"
import { THIS } from "../start/where"
import type { ScreenProps } from "../tabs"
import { Button, Buttons } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Field } from "../ui/Field"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { TroubleCard } from "../ui/Trouble"
import { NEW_KEY, putting, secret } from "./asked"
import { Gone, Key } from "./Key"
import { PutKey, useMayPut } from "./PutKey"
import { useKeyDoor } from "./keys"
import { useNamed } from "./named"
import { NotYet, Room } from "./Room"
import { listed } from "./say"
import { endsSoon, inOrder, IS, replacing, titleOf, upper, userOf, type Secret } from "./secrets"
import { inside } from "./when"
import { useAll } from "./use"

const MANY = 8

export function Vault({ tabId }: ScreenProps) {
  const where = useKeyDoor(useFactory()) === "window" ? `in a window of ${THIS}` : "on the computer of the factory"
  return (
    <Room tabId={tabId} title="Vault" says={`Keys and passwords for other services. You type them in once, ${where}. After that nobody can read them: not an agent, not an outside agent, and not you.`}>
      <Inside />
    </Room>
  )
}

function Inside() {
  const { project } = useAround()
  const { can, list } = useAll("secrets.list", project ? { project: project.id } : {}, project?.id)
  const mayPut = useMayPut()
  const all = useMemo(() => inOrder(list.data?.items ?? []), [list.data])
  if (can === "unknown") return null
  if (can === "role") return <Empty title="Only for who works here">Which keys there are is shown to the members and owners of the factory.</Empty>
  if (can === "no") return <NotYet what="keep keys" />
  const put = mayPut ? (
    <Button icon={IconPlus} onPress={() => putting.set(NEW_KEY)}>
      Put in a key…
    </Button>
  ) : null
  // Locked is a matter of the place, so it is said once and not at every key.
  const closed = all.filter(({ state }) => state === "closed")
  return (
    <>
      <Read of={list} what="The keys" holds="Every key that is there stays there.">
        {() =>
          all.length ? (
            <>
              {closed.length ? <TroubleCard inside mark="stuck" title={closed.length === all.length ? "The vault is locked" : "One place with keys is locked"} works="Everything that needs no key goes on." we={`We hold what needs ${closed.length === 1 ? `“${titleOf(closed[0]!)}”` : `one of these ${closed.length} keys`}, and go on as soon as it is open.`} you="Open it on the computer of the factory, with the password of that computer. The computer asks for it, not Daychain." /> : null}
              <List all={all} />
            </>
          ) : (
            <Empty title="No keys yet" act={put}>
              A key is only needed for a service that wants one. When you connect such a service, it says which.
            </Empty>
          )
        }
      </Read>
      {all.length && put ? <Buttons>{put}</Buttons> : null}
      <Entries page="vault" without={["keys/<key>"]} />
      <Key all={all} />
      <Gone />
      <PutKey />
    </>
  )
}

function List({ all }: { all: readonly Secret[] }) {
  const [text, setText] = useState("")
  const words = text.trim().toLowerCase()
  const shown = all.filter(({ name, about }) => `${name} ${about}`.toLowerCase().includes(words))
  return (
    <div className="connect-list-of">
      {all.length > MANY ? <Field label="Find a key" bare icon={IconSearch} type="search" value={text} onChange={setText} example="Find a key" /> : null}
      {shown.length ? (
        <RowList label="Keys">
          {shown.map((each) => (
            <Line key={each.id} of={each} />
          ))}
        </RowList>
      ) : (
        <p className="connect-says">No key fits “{text.trim()}”.</p>
      )}
    </div>
  )
}

/** Who uses it and when it was used last, or what is the matter with it. */
function sayKey(of: Secret, now: number, named: (id: string) => string | undefined): string {
  if (of.state !== "ready") return IS[of.state].says
  const users = [...new Set((of.usedBy ?? []).map((each) => userOf(each, named)))]
  const by = of.usedBy ? (users.length ? `Used by ${users.length > 2 ? `${users[0]} and ${users.length - 1} others` : listed(users)}` : "Nothing uses it at the moment") : ""
  const last = of.lastUsed ? `last used ${inside(of.lastUsed, now)}` : of.lastUsed === null ? "never used so far" : ""
  const ends = endsSoon(of, now) ? `It ends ${inside(of.ends!, now)}` : ""
  return [upper([by, last].filter(Boolean).join(", ")), ends].filter(Boolean).join(". ") || IS.ready.says
}

function Line({ of }: { of: Secret }) {
  const now = useNow()
  const named = useNamed()
  const mayPut = useMayPut()
  const { mark, act } = IS[of.state]
  // What another place gives cannot be replaced from here, and a sign-in is renewed with the connection it belongs to.
  const here = !of.place || of.place === "file"
  return (
    <Row
      lead={<StateMark of={endsSoon(of, now) ? "stuck" : mark} />}
      title={titleOf(of)}
      says={sayKey(of, now, named)}
      onOpen={() => secret.set(of.id)}
      act={
        mayPut && here && of.kind !== "sign_in" && of.state !== "closed" ? (
          <Button kind={act || endsSoon(of, now) ? "plain" : "bare"} onPress={() => replacing(of)}>
            {act ?? "Replace"}…<span className="sr-only"> {titleOf(of)}</span>
          </Button>
        ) : undefined
      }
    />
  )
}
