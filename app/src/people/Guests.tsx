// Outside agents: who of them is in, for whom, with which limits, what they did, what they ask for, and the way in for one more.

import { IconSearch } from "@tabler/icons-react"
import { useEffect, useState } from "react"
import { Request } from "../ask/Request"
import { useCan, useRead, type Ask } from "../calls"
import { useNow } from "../format"
import { useTabScroll } from "../remember"
import { useStore } from "../store"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { AgentFace } from "../ui/Faces"
import { Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Loading } from "../ui/Loading"
import { Page, PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { sayWhen } from "../ui/When"
import { SideSheet } from "../ui/Window"
import { guest, inviting } from "./asked"
import { Connect, useWanted } from "./Connect"
import { Did } from "./Did"
import { sayDay, type Program } from "./allowed"
import { Guest, useDoor } from "./Guest"
import { asksIn, faceIs } from "./known"
import { Phone } from "./Phone"
import { Unread } from "./Unread"
import { PAGE, useWhole } from "./whole"
import { inWords } from "../words"
import "../styles/start.css"
import "../styles/people.css"

const MANY = 8

export function Guests({ tabId }: ScreenProps) {
  const scroll = useTabScroll<HTMLDivElement>(tabId)
  const self = useRead("me.get", {})
  const me = self.data?.person ?? null
  const list = useWhole("programs.list", PAGE)
  const asks = useWhole("asks.list", PAGE)
  const mayAdd = useCan("programs.create")
  const wanted = useWanted()
  const asking = useStore(inviting, (what) => what)
  const open = useStore(guest, (id) => id)
  const all = list.data?.items ?? []
  const owner = me?.role === "owner"
  const inside = all.filter(({ state }) => state === "on" || state === "waits")
  const outside = all.filter(({ state }) => state === "off" || state === "ended")
  // One that was shut out here stays where it was, so that the way back is where the press was.
  const [kept, setKept] = useState<string | null>(null)
  const single = inside.length === 1 ? inside[0]! : inside.length === 0 ? (outside.find(({ id }) => id === kept) ?? null) : null
  const singleId = single?.id ?? null
  useEffect(() => void (singleId && setKept(singleId)), [singleId])
  // The factory gives an owner the requests of everybody, and everybody else only their own.
  const requests = (asks.data?.items ?? []).filter((ask) => ask.state === "open" && ask.by.kind === "program" && (owner || ask.by.for === null || ask.by.for === me?.name))
  const mine = (wanted.wanted && requests.find((ask) => asksIn(wanted.wanted!, ask))) || null
  const shown = all.find(({ id }) => id === open) ?? null

  if (list.is === "loading" || self.is === "loading") return <div className="people" ref={scroll}><Page><Loading shape="page" what="the outside agents" /></Page></div>
  return (
    <div className="people" ref={scroll} tabIndex={-1}>
      <Page>
        <PageHead title="Outside agents" says="Claude Code, Codex and others can work with your factory: read, talk, start goals, everything the app can. Each one comes in for a person, with limits and an end." />
        {asks.is === "failed" ? <Unread title="What they ask for could not be read" why={asks.why} holds="Nothing that they ask for happens without a yes." /> : <Requests asks={requests.filter((ask) => ask !== mine)} />}
        {list.is === "failed" ? (
          <Unread title="The outside agents could not be read" why={list.why} holds="What each of them may do stays as it was." />
        ) : single ? (
          <>
            <Guest key={single.id} program={single} />
            <Did key={`${single.id}/did`} program={single} owner={owner} />
          </>
        ) : inside.length ? (
          <Several of={inside} owner={owner} />
        ) : (
          <p className="people-none">{owner ? "No outside agent is in at the moment." : "No outside agent works for you at the moment."}</p>
        )}
        {outside.some((program) => program !== single) ? (
          <Fold name={`Shut out or over, ${outside.filter((program) => program !== single).length}`}>
            <RowList label="Shut out or over">
              {outside.filter((program) => program !== single).map((program) => (
                <Line key={program.id} program={program} />
              ))}
            </RowList>
          </Fold>
        ) : null}
        {mayAdd === "yes" || mayAdd === "away" ? <Connect {...wanted} programs={all} me={me?.id ?? null} ask={mine} /> : null}
      </Page>
      <One program={shown} owner={owner} onClose={() => guest.set(null)} />
      <Phone open={asking === "computer"} computer onClose={() => inviting.set(null)} />
    </div>
  )
}

/** What they ask a person for, one at a time. */
function Requests({ asks }: { asks: readonly Ask[] }) {
  const [at, setAt] = useState<string | null>(null)
  const [last, setLast] = useState<Ask | null>(null)
  const now = asks.find(({ id }) => id === at) ?? asks[0] ?? null
  if (now && now !== last) setLast(now)
  // The one that was just answered stays until somebody goes on, or its end could not be read.
  const shown = at !== null && !asks.some(({ id }) => id === at) && last?.id === at ? last : now
  if (!shown) return null
  const others = asks.filter(({ id }) => id !== shown.id)
  return (
    <div className="people-asks">
      <Request key={shown.id} of={shown} next={others.length ? { left: others.length, go: () => setAt(others[0]!.id) } : undefined} />
    </div>
  )
}

/** An owner gets all of them from the factory, everybody else only their own: then the title must not count the house. */
function Several({ of, owner }: { of: readonly Program[]; owner: boolean }) {
  const [find, setFind] = useState("")
  const words = find.trim().toLowerCase()
  const shown = of.filter((program) => `${program.name} ${program.for.name}`.toLowerCase().includes(words))
  return (
    <Section title={`${inWords(of.length)} ${owner ? "are in" : "work for you"}`}>
      {of.length > MANY ? (
        <div className="people-find">
          <Field label="Find an outside agent" bare icon={IconSearch} type="search" value={find} onChange={setFind} example="Its name, or the person" />
        </div>
      ) : null}
      {shown.length ? (
        <RowList label="Outside agents">
          {shown.map((program) => (
            <Line key={program.id} program={program} />
          ))}
        </RowList>
      ) : (
        <p className="people-none">No outside agent fits “{find.trim()}”.</p>
      )}
    </Section>
  )
}

function Line({ program }: { program: Program }) {
  const now = useNow()
  const door = useDoor(program)
  const { goals, calls } = program.usedToday
  const on = program.state === "on" || program.state === "waits"
  const today = goals ? `${goals === 1 ? "One goal" : `${goals} goals`} today` : calls ? "It only looked at things today" : program.used ? `Last here ${sayWhen(program.used, now)}` : "It has not come in yet"
  const says = door.why ? `${door.why.what} ${door.why.now}` : on ? `${today}. Until ${sayDay(program.grant.ends, now)}` : program.state === "ended" ? "Its time is over" : "Shut out"
  return (
    <Row
      lead={<AgentFace id={program.id} name={program.name} state={faceIs(program, now)} size="l" guest quiet />}
      title={program.name}
      says={says}
      onOpen={() => guest.set(program.id)}
      act={
        on && door.can ? (
          <Button busy={door.busy} off={door.off} onPress={() => void door.out(false)}>
            Shut out<span className="sr-only"> {program.name}</span>
          </Button>
        ) : program.state === "off" && door.canStart ? (
          <Button busy={door.busy} off={door.off} onPress={door.letIn}>
            Let it in again<span className="sr-only">: {program.name}</span>
          </Button>
        ) : undefined
      }
    />
  )
}

/** The same card from the right, while the list stays in view. */
function One({ program, owner, onClose }: { program: Program | null; owner: boolean; onClose: () => void }) {
  const [last, setLast] = useState(program)
  if (program && program !== last) setLast(program)
  return (
    <SideSheet open={!!program} onClose={onClose} title={(program ?? last)?.name ?? "An outside agent"}>
      {program ? (
        <div className="people-one">
          <Guest key={program.id} program={program} titled />
          <Did key={`${program.id}/did`} program={program} owner={owner} />
        </div>
      ) : null}
    </SideSheet>
  )
}
