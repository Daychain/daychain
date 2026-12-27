// Who is in: everybody of this factory, what each may do, on which devices, and the way in for one more. It is made for
// three people and for thirty: above eight there is a search, and the buttons stand at the top.

import { IconChevronDown, IconDeviceMobile, IconPlus, IconSearch } from "@tabler/icons-react"
import { useState } from "react"
import type { Role } from "@protocol"
import { useName } from "../ask/name"
import { offWhileAway, useCan, useChange, useRead } from "../calls"
import { useNow } from "../format"
import { usePick, useTabScroll } from "../remember"
import { useWhy, Wrong } from "../start/Shape"
import { THIS } from "../start/where"
import { useStore } from "../store"
import type { ScreenProps } from "../tabs"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { PersonFace } from "../ui/Faces"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton } from "../ui/Menu"
import { Page, PageHead } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { When } from "../ui/When"
import { inviting, person as opened } from "./asked"
import { Decides } from "./Decides"
import { Invite } from "./Invite"
import { Invites } from "./Invites"
import { Person } from "./Person"
import { Phone } from "./Phone"
import { firstName, isIn, roleIs, ROLES, sayPerson, type Person as Somebody } from "./team"
import { Unread } from "./Unread"
import { PAGE, useWhole } from "./whole"
import "../styles/start.css"
import "../styles/people.css"

/** From here on somebody is looked for, and no longer seen at once. */
const MANY = 8
const RANK: Record<Role, number> = { owner: 0, member: 1, viewer: 2 }
type Which = "all" | "here" | "left"
const isWhich = (value: unknown): value is Which => value === "all" || value === "here" || value === "left"

export function People({ tabId }: ScreenProps) {
  const scroll = useTabScroll<HTMLDivElement>(tabId)
  const name = useName()
  const me = useRead("me.get", {})
  const people = useWhole("people.list", PAGE)
  const all = people.data?.items ?? []
  const mayInvite = useCan("invites.create")
  const open = useStore(opened, (id) => id)
  const asking = useStore(inviting, (what) => what)
  const own = me.data?.person.id ?? null
  const owner = me.data?.person.role === "owner"
  const off = mayInvite === "away" ? offWhileAway(name) : undefined
  const many = all.length > MANY
  const ways =
    mayInvite === "yes" || mayInvite === "away" ? (
      <>
        {owner ? (
          <Button kind="main" icon={IconPlus} off={off} onPress={() => inviting.set("person")}>
            Invite somebody
          </Button>
        ) : null}
        <Button icon={IconDeviceMobile} off={off} onPress={() => inviting.set("phone")}>
          Connect my phone
        </Button>
      </>
    ) : null

  if (people.is === "loading") return <div className="people" ref={scroll}><Page><Loading shape="page" what="the people" /></Page></div>
  return (
    <div className="people" ref={scroll} tabIndex={-1}>
      <Page>
        <PageHead title="People" act={many ? <span className="people-ways">{ways}</span> : undefined} />
        {many ? <Invites owner={owner} /> : null}
        {people.data ? <Everybody all={all} own={own} owner={owner} many={many} tabId={tabId} /> : people.is === "failed" ? <Unread title="The people could not be read" why={people.why} holds="Everybody who is in stays in, and works on." /> : null}
        {many ? null : <Buttons>{ways}</Buttons>}
        {many ? null : <Invites owner={owner} />}
        <Decides people={all} owner={owner} />
      </Page>
      <Person person={all.find(({ id }) => id === open) ?? null} people={all} own={own} owner={owner} onClose={() => opened.set(null)} />
      <Invite open={asking === "person"} onClose={() => inviting.set(null)} />
      <Phone open={asking === "phone" || asking === "computer"} computer={asking === "computer"} onClose={() => inviting.set(null)} />
    </div>
  )
}

type ListProps = { all: readonly Somebody[]; own: string | null; owner: boolean; many: boolean; tabId: string }

function Everybody({ all, own, owner, many, tabId }: ListProps) {
  const now = useNow()
  const name = useName()
  const [find, setFind] = useState("")
  const [picked, setWhich] = usePick<Which>(`${tabId}/which`, "all", isWhich)
  const which = many ? picked : "all"
  const devices = useWhole("devices.list", PAGE)
  const programs = useWhole("programs.list", PAGE)
  const gone = useWhole("people.list", which === "left" ? { ...PAGE, removed: true } : null)
  const change = useChange("people.change_role")
  const why = useWhy(change.now)
  const [who, setWho] = useState("")
  const mayChange = useCan("people.change_role")
  const thisDevice = useRead("me.get", {}).data?.device?.id ?? null

  const says = (person: Somebody): string =>
    sayPerson(
      person,
      (devices.data?.items ?? []).filter((device) => device.person === person.id && isIn(device, now)),
      (programs.data?.items ?? []).filter((program) => program.for.id === person.id && program.state === "on"),
      { own: person.id === own ? thisDevice : null, here: THIS === "this Mac" ? "This Mac" : "This computer", short: many },
    )
  const from = which === "left" ? (gone.data?.items ?? []).filter(({ removed }) => removed !== null) : which === "here" ? all.filter(({ here }) => here) : all
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = from
    .map((person) => ({ person, line: which === "left" ? "" : says(person) }))
    .filter(({ person, line }) => words.every((word) => `${person.name} ${roleIs(person.role).name} ${line}`.toLowerCase().includes(word)))
    .sort((a, b) => Number(b.person.id === own) - Number(a.person.id === own) || RANK[a.person.role] - RANK[b.person.role] || a.person.name.localeCompare(b.person.name))
  const give = async (person: Somebody, role: Role): Promise<void> => {
    setWho(person.name)
    const end = await change.send({ person: person.id, role }, { says: "the new role" })
    if (end.is === "done") say(`${firstName(person.name)} is ${role === "owner" ? "an owner" : `a ${role}`} now`)
  }
  const owners = all.filter(({ role }) => role === "owner").length

  return (
    <>
      {many ? (
        <div className="people-find">
          <Field label="Find somebody" bare icon={IconSearch} type="search" value={find} onChange={setFind} example="A name, a role, a device" />
          <Segments label="Who to show" of={[{ id: "all", name: "Everybody", count: all.length }, { id: "here", name: "Here now", count: all.filter(({ here }) => here).length }, { id: "left", name: "No longer here" }]} value={which} onChoose={setWhich} />
        </div>
      ) : null}
      {why ? <Wrong what={`${firstName(who)} has the same role as before. ${why.what}`} now={why.now} /> : null}
      {devices.is === "failed" || programs.is === "failed" ? <Wrong what="Their devices could not be read." now="Who is in is right. On what they work is missing here." /> : null}
      {which === "left" && gone.is === "loading" ? <Loading shape="list" what="who was here" /> : null}
      {which === "left" && gone.is === "failed" ? <Unread title="Who was here could not be read" why={gone.why} holds="Everybody who is in stays in." /> : null}
      {shown.length ? (
        <div className="people-list">
          <RowList label={which === "left" ? "Who is no longer here" : "People"}>
            {shown.map(({ person, line }) => {
              const role = roleIs(person.role)
              const canGive = owner && person.id !== own && which !== "left" && (mayChange === "yes" || mayChange === "away")
              const last = person.role === "owner" && owners === 1
              return (
                <Row
                  key={person.id}
                  lead={<PersonFace name={person.name} size="l" quiet />}
                  title={person.name}
                  says={which === "left" ? <>Left <When at={person.removed!} />. What they did stays in the record.</> : line}
                  end={which === "left" ? undefined : canGive ? undefined : role.name}
                  act={
                    canGive ? (
                      <MenuButton
                        className="button"
                        label={`Role of ${person.name}: ${role.name}`}
                        title="Change the role"
                        note={mayChange === "away" ? offWhileAway(name) : last ? `${firstName(person.name)} is the only owner. Make somebody else an owner first.` : "The factory asks for your yes."}
                        items={ROLES.map(({ id, name: title, says: does }) => ({ id, label: title, says: does, checked: id === person.role, disabled: mayChange === "away" || (last && id !== "owner"), onSelect: () => void (id !== person.role && give(person, id)) }))}
                      >
                        <span>{change.busy && who === person.name ? "Waits for your yes" : role.name}</span>
                        <Icon of={IconChevronDown} size={14} />
                      </MenuButton>
                    ) : undefined
                  }
                  onOpen={which === "left" ? undefined : () => opened.set(person.id)}
                />
              )
            })}
          </RowList>
        </div>
      ) : which === "left" && gone.is !== "there" ? null : (
        <p className="people-none">{words.length ? `Nobody here fits “${find.trim()}”.` : which === "here" ? "Nobody has the factory open at the moment." : "Nobody has left."}</p>
      )}
    </>
  )
}
