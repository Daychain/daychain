// The page "Connections": which services agents may use and what for, what was taken over from elsewhere, and finding one more.

import { IconSearch } from "@tabler/icons-react"
import { useMemo, useState } from "react"
import { Entries } from "../settings/Entries"
import { useAround } from "../settings/around"
import { Read } from "../settings/Read"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Field } from "../ui/Field"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { useCanSoon } from "../change/soon"
import { Add } from "./Add"
import { connection, find, putting } from "./asked"
import { Finder } from "./Finder"
import { hostsNamed } from "./keys"
import { isStuck, useKeys } from "./KeyFor"
import { One, useDeeds } from "./One"
import { PluginSheet } from "./Plugin"
import { Plugins } from "./Plugins"
import { PutKey, useMayPut } from "./PutKey"
import { NotYet, Room } from "./Room"
import { HOW, inOrder, sayLine, type Connection } from "./say"
import { IS } from "./secrets"
import { isThere, useAll } from "./use"

const MANY = 8
/** What can be set of one connection stands in its own sheet, where somebody sees which one it is. */
const IN_SHEET = ["on", "tools", "roles", "key", "hosts", "limits.callsPerSession", "limits.callsPerDay", "limits.seconds", "limits.resultBytes", "limits.dayUsd"].map((each) => `connectors/<connector>/${each}`).concat("lists.<list>")

export function Connections({ tabId }: ScreenProps) {
  return (
    <Room tabId={tabId} title="Connections" says="Other services that your team may look things up in, or change something in. You set for each thing what is allowed.">
      <Inside tabId={tabId} />
    </Room>
  )
}

function Inside({ tabId }: { tabId: string }) {
  const { project } = useAround()
  const at = project ? { project: project.id } : {}
  const { can, list } = useAll("connectors.list", at, project?.id)
  const plugins = useAll("plugins.list", at, project?.id)
  const finds = [useCanSoon("connectors.find", project?.id), useCanSoon("plugins.find", project?.id)]
  const keys = useKeys(useMemo(() => (list.data?.items ?? []).flatMap(({ secrets }) => secrets), [list.data]))
  const stuck = keys.filter(isStuck).map(({ name }) => name).join(" ")
  const all = useMemo(() => inOrder(list.data?.items ?? [], ({ secrets }) => secrets.some((name) => stuck.split(" ").includes(name))), [list.data, stuck])
  const here = useMemo(() => new Set([...all.map(({ id }) => id), ...(plugins.list.data?.items ?? []).map(({ source }) => source)]), [all, plugins.list.data])
  if (can === "unknown") return null
  if (can === "role") return <Empty title="Only for who works here">You can see what the team does. What it is connected to is shown to its members and owners.</Empty>
  if (can === "no" && !isThere(plugins.can)) return <NotYet what="connect other services" />
  return (
    <>
      {isThere(can) ? (
        <Read of={list} what="The connections" holds="What agents may do there stays as it was.">
          {() => (all.length ? <List all={all} /> : <Empty title="Nothing is connected yet" act={finds.some(isThere) ? <Button onPress={() => find()}>Find something to connect</Button> : undefined}>Your team works with your code and with what is in it. Here you can let it look things up elsewhere, for example in your list of issues.</Empty>)}
        </Read>
      ) : null}
      <Plugins of={plugins.list} can={plugins.can} />
      <Finder project={project?.id} here={here} tabId={tabId} />
      <Entries page="connections" without={IN_SHEET} />
      <One all={all} />
      <Add />
      <PluginSheet />
      <PutKey />
    </>
  )
}

function List({ all }: { all: readonly Connection[] }) {
  const [text, setText] = useState("")
  const words = text.trim().toLowerCase()
  const shown = all.filter(({ name, about }) => `${name} ${about}`.toLowerCase().includes(words))
  return (
    <div className="connect-list-of">
      {all.length > MANY ? <Field label="Find a connection" bare icon={IconSearch} type="search" value={text} onChange={setText} example="Find a connection" /> : null}
      {shown.length ? (
        <RowList label="Connections">
          {shown.map((each) => (
            <Line key={each.id} of={each} />
          ))}
        </RowList>
      ) : (
        <p className="connect-says">No connection fits “{text.trim()}”.</p>
      )}
    </div>
  )
}

function Line({ of }: { of: Connection }) {
  const [key] = useKeys(of.secrets)
  const mayPut = useMayPut()
  const deeds = useDeeds(of)
  const open = (): void => connection.set(of.id)
  // A connection whose key ran out works again after one press here. Anything else wants a look at it first.
  const stuck = key && isStuck(key)
  const locked = key?.entry?.state === "closed"
  const put = (): void => putting.set({ do: key!.is === "missing" ? "add" : "replace", name: key!.name, about: key!.entry?.about || of.name, hosts: key!.entry?.hosts?.length ? key!.entry.hosts : hostsNamed(of.sends), kind: "key", fixed: true })
  const sr = <span className="sr-only">: {of.name}</span>
  return (
    <Row
      lead={<StateMark of={stuck ? "stuck" : locked ? IS.closed.mark : HOW[of.state].mark} />}
      title={of.name}
      says={stuck ? (key.is === "missing" ? "Its key is not in the vault yet" : "Its key does not work any more. Put in a new one") : locked ? "It waits until the vault is open again" : sayLine(of)}
      onOpen={open}
      act={
        stuck && mayPut ? <Button onPress={put}>{key.is === "missing" ? "Put the key in…" : "New key…"}{sr}</Button>
        : of.state === "changed" || of.state === "sign_in_again" ? <Button onPress={open}>{of.state === "changed" ? "Look what is new" : "Sign in…"}{sr}</Button>
        : of.state === "no_answer" && deeds.test.drawn ? <Button busy={deeds.test.busy} off={deeds.test.off} onPress={deeds.try}>Try it now{sr}</Button>
        : (of.state === "paused" || of.state === "off") && deeds.change.drawn ? <Button busy={deeds.change.busy} off={deeds.change.off} onPress={() => deeds.turn(true)}>Switch it on…{sr}</Button>
        : undefined
      }
    />
  )
}
