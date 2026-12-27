// "Why is it so?" The reason that it was made like this, where each part of it was set, what would hold without that, and
// which change made it so. The factory says all of it but the reason.

import { useState } from "react"
import { useCan, useRead } from "../calls"
import { useNow } from "../format"
import { useAround } from "../settings/around"
import { guardsOf, settingOf } from "../settings/map"
import { isEmpty, saidWhen, shows } from "../settings/shows"
import { whence } from "../settings/whence"
import { Button } from "../ui/Button"
import { Facts, type Fact } from "../ui/Facts"
import { Loading } from "../ui/Loading"
import { openSheet } from "./asked"
import { useVersions } from "./history"
import { plain } from "./way"

type Props = {
  /** The reason, where Daychain has one. */
  because?: string
  /** The settings it is made of, each with what it is called here. */
  of: readonly (readonly [name: string, key: string])[]
  /** Words that a change says when it is about this: "(coder)". */
  about?: string
}

export function Why({ because, of, about }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <div className="how-why">
      <Button kind="link" pressed={open} onPress={() => setOpen(!open)}>
        {open ? "That is enough" : "Why is it so?"}
      </Button>
      {open ? <Reasons because={because} of={of} about={about} /> : null}
    </div>
  )
}

function Reasons({ because, of, about }: Props) {
  const { project, told, shared } = useAround()
  const now = useNow()
  const mayRules = useCan("rules.list", project?.id)
  const guards = [...new Set(of.flatMap(([, key]) => (settingOf(key) ? guardsOf(settingOf(key)!) : [])))]
  const rules = useRead("rules.list", guards.length && mayRules === "yes" && project ? { project: project.id, limit: 100 } : null)
  const care = rules.data?.items.filter(({ key }) => (guards as string[]).includes(key)) ?? []
  const less = care.filter(({ weaker }) => weaker)
  const facts = of.flatMap(([name, key]): Fact[] => {
    const it = told.get(key)
    if (!it) return []
    const from = whence({ value: it.value, from: it.from, where: it.where, locked: it.locked }, shared, now)
    return [[name, <From key={key} id={key} from={from} own={it.from === "factory" || it.from === "project" || it.from === "person"} where={it.where} />]]
  })
  return (
    <div className="how-reasons">
      {because ? <p>{because}</p> : null}
      {facts.length ? <Facts of={facts} /> : null}
      {less.length ? (
        <ul className="how-list">
          {less.map(({ key, says, by }) => (
            <li key={key}>
              {says} {by ? `${by} said yes to that.` : ""}
            </li>
          ))}
        </ul>
      ) : care.length ? (
        <p>What protects here is as careful as Daychain has it. Before something protects less, an owner has to say yes.</p>
      ) : null}
      {about ? <Changed about={about} /> : null}
    </div>
  )
}

/** Where one value comes from. For one that was set here, also what would hold without it. */
function From({ id, from, own, where }: { id: string; from: string; own: boolean; where: string | null }) {
  const { project } = useAround()
  const can = useCan("settings.get", project?.id)
  const got = useRead("settings.get", own && can === "yes" && project ? { project: project.id, key: id } : null)
  const entry = settingOf(id)
  const below = got.data?.below
  const said = below && entry && !isEmpty(below.value) ? (typeof below.value === "string" && below.value.startsWith("@") ? plain(below.value) : shows(entry.holds, below.value)) : null
  return (
    <>
      {from}
      {said ? `. Without that it would be: ${said}` : ""}
      {where ? <small className="how-where mono">{where.replace(/:(\d+)$/, ", line $1")}</small> : null}
    </>
  )
}

/** The changes that say something about this, the newest first. */
function Changed({ about }: { about: string }) {
  const { can, list } = useVersions()
  const now = useNow()
  if (!can) return null
  if (list.is === "loading") return <Loading shape="list" what="What was changed" />
  if (list.is === "failed") return <p>What was changed could not be read just now.</p>
  const mine = list.data.items.filter(({ says }) => says.some((line) => line.includes(about)))
  if (!mine.length) return <p>Nobody has changed it since this factory began.</p>
  return (
    <p>
      {mine.length === 1 ? "Changed once" : `Changed ${mine.length} times`}, the last time {saidWhen(mine[0]!.at, now)}.{" "}
      <Button kind="link" onPress={() => openSheet({ is: "versions", about })}>
        Look at it, or go back
      </Button>
    </p>
  )
}
