// One person: what they may do, on which devices, which outside agents work for them, and the way out.

import { IconDeviceDesktop, IconTerminal2, IconWorld } from "@tabler/icons-react"
import { useEffect, useState } from "react"
import type { Role } from "@protocol"
import { useName } from "../ask/name"
import { offWhileAway, useCan, useChange, useRead } from "../calls"
import { sayDay } from "./allowed"
import { useNow } from "../format"
import { useFactory } from "../here"
import { goPage } from "../rooms"
import { useWhy, Wrong } from "../start/Shape"
import { THIS } from "../start/where"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { AgentFace, PersonFace } from "../ui/Faces"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton } from "../ui/Menu"
import { Row, RowList } from "../ui/Row"
import { StateWord } from "../ui/StateMark"
import { sayWhen } from "../ui/When"
import { SideSheet } from "../ui/Window"
import { SAY } from "../words"
import { guest } from "./asked"
import { firstName, isIn, projectsOf, roleIs, ROLES, takes, type Device, type Person as Somebody } from "./team"
import { PAGE, useWhole } from "./whole"

type Props = { person: Somebody | null; people: readonly Somebody[]; own: string | null; owner: boolean; onClose: () => void }

export function Person({ person, people, own, owner, onClose }: Props) {
  // It keeps what it shows while it goes away.
  const [last, setLast] = useState(person)
  if (person && person !== last) setLast(person)
  return (
    <SideSheet open={!!person} onClose={onClose} title={(person ?? last)?.name ?? "Somebody"}>
      {person ? <Inside key={person.id} person={person} people={people} me={person.id === own} owner={owner} onClose={onClose} /> : null}
    </SideSheet>
  )
}

function Inside({ person, people, me, owner, onClose }: { person: Somebody; people: readonly Somebody[]; me: boolean; owner: boolean; onClose: () => void }) {
  const now = useNow()
  const last = person.role === "owner" && people.filter(({ role }) => role === "owner").length === 1
  return (
    <div className="people-one">
      <div className="people-head">
        <PersonFace name={person.name} size="x" quiet />
        <p>
          <span>
            {roleIs(person.role).name}. Here since {sayDay(person.added, now)}.
          </span>
          {person.here ? <StateWord of="working" says="Has the factory open now" /> : null}
        </p>
      </div>
      <RolePart person={person} me={me} owner={owner} last={last} />
      <Projects person={person} me={me} owner={owner} />
      <Devices person={person} me={me} seen={me || owner} />
      <Programs person={person} seen={me || owner} onClose={onClose} />
      {owner && !me ? <Out person={person} people={people} last={last} onClose={onClose} /> : null}
    </div>
  )
}

function RolePart({ person, me, owner, last }: { person: Somebody; me: boolean; owner: boolean; last: boolean }) {
  const name = useName()
  const can = useCan("people.change_role")
  const change = useChange("people.change_role")
  const why = useWhy(change.now)
  const first = firstName(person.name)
  if (!owner || me || (can !== "yes" && can !== "away"))
    return (
      <section>
        <h3>What {me ? "you" : first} may do</h3>
        <p>
          {me ? roleIs(person.role).you : roleIs(person.role).says} {me && !last ? "Another owner can change that." : me && owner ? "You are the only owner. Make somebody else an owner before you give it up." : "An owner can change that."}
        </p>
      </section>
    )
  return (
    <section>
      <h3>What {first} may do</h3>
      <p className="people-says">{last ? `${first} is the only owner. Make somebody else an owner first.` : "It counts on all their devices at once. The factory asks for your yes."}</p>
      <Choices
        label={`What ${first} may do`}
        value={person.role}
        off={change.busy || last || can === "away"}
        onChoose={(id) => {
          if (id !== person.role) void change.send({ person: person.id, role: id as Role }, { says: "the new role" }).then((end) => void (end.is === "done" && say(`${first} is ${id === "owner" ? "an owner" : `a ${id}`} now`)))
        }}
        of={ROLES.map(({ id, name: title, says }) => ({ id, title, says }))}
      />
      {can === "away" ? <p className="people-says">{offWhileAway(name)}</p> : null}
      {why ? <Wrong what={`${first} has the same role as before. ${why.what}`} now={why.now} /> : null}
    </section>
  )
}

/** Another role in single projects. It is there as soon as the factory says what somebody is in them, and takes a project with a role. */
function Projects({ person, me, owner }: { person: Somebody; me: boolean; owner: boolean }) {
  const own = projectsOf(person)
  const form = useRead("operations.get", own ? { name: "people.change_role" } : null)
  const projects = useRead("factory.status", own ? {} : null).data?.projects ?? []
  const can = useCan("people.change_role")
  const change = useChange("people.change_role")
  const why = useWhy(change.now)
  // An owner of the factory is one in every project, so there is nothing to set.
  if (!own || person.role === "owner" || !projects.length || !takes(form.data?.input, "project")) return null
  const may = owner && !me && can === "yes"
  return (
    <section>
      <h3>In single projects</h3>
      <RowList label="Role in single projects">
        {projects.map((project) => {
          const role = own.find((each) => each.project === project.id)?.role
          const word = role ? roleIs(role).name : `${roleIs(person.role).name}, as everywhere`
          // The field is not in the form that this app was built with. The factory said that it takes it.
          const give = (id: Role): void => void change.send({ person: person.id, role: id, project: project.id } as Parameters<typeof change.send>[0], { says: "the role in this project" })
          return (
            <Row
              key={project.id}
              title={project.name}
              end={may ? undefined : word}
              act={
                may ? (
                  <MenuButton className="button" label={`Role in ${project.name}: ${word}`} items={ROLES.map(({ id, name, says }) => ({ id, label: name, says, checked: id === (role ?? person.role), disabled: change.busy, onSelect: () => give(id) }))}>
                    {word}
                  </MenuButton>
                ) : undefined
              }
            />
          )
        })}
      </RowList>
      {why ? <Wrong what={why.what} now={why.now} /> : null}
    </section>
  )
}

const SIGN = { desktop: IconDeviceDesktop, browser: IconWorld, command: IconTerminal2 } as const
const WHAT: Record<Device["surface"], string> = { desktop: "The app", browser: "In a browser", command: "In a terminal" }

function Devices({ person, me, seen }: { person: Somebody; me: boolean; seen: boolean }) {
  const now = useNow()
  const list = useWhole("devices.list", PAGE)
  const own = useRead("me.get", {}).data?.device?.id ?? null
  // The factory gives everybody only their own.
  if (!seen) return null
  const all = (list.data?.items ?? []).filter((device) => device.person === person.id && isIn(device, now)).sort((a, b) => Number(b.id === own) - Number(a.id === own) || (b.used ?? 0) - (a.used ?? 0))
  return (
    <section>
      <h3>Devices</h3>
      {list.is === "loading" ? <Loading shape="list" what="the devices" /> : list.is === "failed" ? <Wrong what="The devices could not be read." now="Whoever is signed in stays signed in." /> : all.length ? (
        <RowList label="Devices">
          {all.map((device) => (
            <DeviceRow key={device.id} device={device} here={device.id === own} />
          ))}
        </RowList>
      ) : (
        <p className="people-says">{me ? "You are" : `${firstName(person.name)} is`} not signed in anywhere.</p>
      )}
    </section>
  )
}

function DeviceRow({ device, here }: { device: Device; here: boolean }) {
  const now = useNow()
  const name = useName()
  const can = useCan("devices.sign_out")
  const out = useChange("devices.sign_out")
  const why = useWhy(out.now)
  const go = (alsoWhatItAdded: boolean): void =>
    void out.send({ device: device.id, alsoWhatItAdded }, { says: "signing it out" }).then((end) => void (end.is === "done" && say(end.data.devices.length > 1 ? `${end.data.devices.length} devices are signed out` : `${device.name} is signed out`)))
  return (
    <Row
      lead={<Icon of={SIGN[device.surface]} />}
      title={device.name}
      says={why ? `${why.what} ${why.now}` : `${WHAT[device.surface]}. ${here ? "You are on it now" : device.used ? `Last used ${sayWhen(device.used, now)}` : "Not used yet"}`}
      end={here ? (THIS === "this Mac" ? "This Mac" : "This one") : undefined}
      act={
        here || (can !== "yes" && can !== "away") ? undefined : (
          <MenuButton
            className="button"
            label={`Sign out ${device.name}`}
            title="Sign it out"
            note={can === "away" ? offWhileAway(name) : undefined}
            items={[
              { id: "one", label: "Sign it out", says: "At once. It needs a new way in to come back.", disabled: can === "away" || out.busy, onSelect: () => go(false) },
              { id: "all", label: "Sign it out, with all that it let in", says: "For a device that is lost: also every device that came in through it.", disabled: can === "away" || out.busy, onSelect: () => go(true) },
            ]}
          >
            {out.busy ? "One moment" : "Sign out"}
          </MenuButton>
        )
      }
    />
  )
}

function Programs({ person, seen, onClose }: { person: Somebody; seen: boolean; onClose: () => void }) {
  const factory = useFactory()
  const list = useWhole("programs.list", PAGE)
  const all = (list.data?.items ?? []).filter((program) => program.for.id === person.id && program.state !== "ended")
  if (!seen || !all.length) return null
  return (
    <section>
      <h3>Outside agents for {firstName(person.name)}</h3>
      <RowList label="Outside agents">
        {all.map((program) => (
          <Row
            key={program.id}
            lead={<AgentFace id={program.id} name={program.name} size="s" guest quiet />}
            title={program.name}
            end={program.state === "on" ? undefined : "Shut out"}
            onOpen={() => {
              onClose()
              guest.set(program.id)
              goPage(factory, "guests")
            }}
          />
        ))}
      </RowList>
    </section>
  )
}

function Out({ person, people, last, onClose }: { person: Somebody; people: readonly Somebody[]; last: boolean; onClose: () => void }) {
  const name = useName()
  const can = useCan("people.remove")
  const remove = useChange("people.remove")
  const why = useWhy(remove.now)
  const [open, setOpen] = useState(false)
  const [to, setTo] = useState<string | null>(null)
  const form = useRead("operations.get", open ? { name: "people.remove" } : null)
  const first = firstName(person.name)
  // Only a factory that takes a name for it can hand over what waits for somebody.
  const hands = takes(form.data?.input, "to")
  const able = people.filter(({ id, role }) => id !== person.id && role !== "viewer")
  useEffect(() => void (hands || setTo(null)), [hands])
  if (can !== "yes" && can !== "away") return null
  const go = async (): Promise<void> => {
    const end = await remove.send({ person: person.id, ...(to ? { to } : {}) } as Parameters<typeof remove.send>[0], { says: `taking ${first} out` })
    if (end.is !== "done") return
    const { devices, programs } = end.data
    say(`${first} is out. Signed out: ${devices} ${devices === 1 ? "device" : "devices"}${programs ? ` and ${programs} outside ${programs === 1 ? "agent" : "agents"}` : ""}`)
    onClose()
  }
  if (!open)
    return (
      <Buttons>
        <Button off={last ? `${first} is the only owner. Make somebody else an owner first.` : can === "away" ? offWhileAway(name) : undefined} onPress={() => setOpen(true)}>
          Take {first} out…
        </Button>
      </Buttons>
    )
  return (
    <section className="people-box">
      <h3>Take {first} out?</h3>
      <p>
        All devices and outside agents of {first} are signed out at once. What {first} did stays in the record, and goals go on. To come back, {first} needs a new invitation.
      </p>
      {hands ? (
        <div className="people-line">
          <span>What waits for {first} goes to</span>
          <MenuButton className="button" label="Who takes over" items={[{ id: "any", label: "Any owner", checked: to === null, onSelect: () => setTo(null) }, ...able.map((each) => ({ id: each.id, label: each.name, checked: to === each.id, onSelect: () => setTo(each.id) }))]}>
            {able.find(({ id }) => id === to)?.name ?? "Any owner"}
          </MenuButton>
        </div>
      ) : null}
      {why ? <Wrong what={`${first} is still in. ${why.what}`} now={why.now} /> : null}
      <Buttons>
        <Button busy={remove.busy} off={can === "away" ? offWhileAway(name) : undefined} onPress={() => void go()}>
          Take {first} out
        </Button>
        <Button kind="bare" onPress={() => setOpen(false)}>
          {SAY.neverMind}
        </Button>
      </Buttons>
    </section>
  )
}
