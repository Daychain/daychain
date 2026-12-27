// What somebody has to know before doing it, and the same thing from somewhere else.

import { IconCopy } from "@tabler/icons-react"
import type { ReactNode } from "react"
import { copy } from "../actions"
import { useSeat } from "../shell/seat"
import { IconButton } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { operation, type Name } from "./book"
import { pageOf, wayOf } from "./places"
import { askedOf, backOf, moreOf, sayOf } from "./sentences"
import { useStands } from "./stands"
import { commandFor, toolText } from "./ways"
import type { Values } from "./things"

const MAY = { owner: "Owners", member: "Members and owners", viewer: "Everybody" } as const

/** Whether an outside agent may do it, and what the person has to do with it. */
function forAgents(name: Name): ReactNode {
  const it = operation(name)
  const asked = askedOf(name)
  if (it.except.agent) return `No. ${it.except.agent}`
  if (asked?.never) return `No. Only a person can do this. ${asked.why}.`
  if (asked) return asked.when ? `Yes, within their limits. When ${asked.when}, a person has to say yes: ${asked.why.charAt(0).toLowerCase()}${asked.why.slice(1)}.` : `They may ask, and you say yes. ${asked.why}.`
  return it.effect === "changes" ? "Yes, within their limits" : "Yes"
}

type Props = { name: Name; values?: Values; version?: string | null; /** Opens another operation, such as the one that takes this back. */ onOpen?: (name: Name) => void; /** The form beside it says what else one has to know. */ beside?: boolean }

export function About({ name, values, version, onOpen, beside = false }: Props) {
  const it = operation(name)
  const way = wayOf(name)
  const more = moreOf(name)
  const back = backOf(name)
  const { name: seat } = useSeat()
  const stands = useStands(name, typeof values?.project === "string" && values.project ? values.project : undefined)
  const facts: Fact[] = [
    ["Who may", MAY[it.role]],
    ["Other agents", forAgents(name)],
    ["Taking it back", back.is === "nothing" ? "It changes nothing" : back.is === "never" ? `Not possible. ${back.why}` : back.is === "yes" ? "Yes, by changing it once more" : onOpen ? <button type="button" className="text-button" onClick={() => onOpen(back.name)}>{sayOf(back.name)}</button> : sayOf(back.name)],
    ...(it.outside ? [["What leaves the factory", it.outside] as const] : []),
    ...(it.takes === "long" ? [["How long it takes", "It goes on by itself, and you can close this"] as const] : []),
    ...(stands === "unknown" ? [] : [["Works today", way.is === "later" ? <Waits of={way.waits} /> : way.is === "command" ? "Only as a command" : stands === "not" ? `Not here. ${seat} does not offer it.` : stands === "newer" ? "Not in this app. Update it first." : "Yes"] as const]),
    ...(pageOf(name) ? [["Its place in the app", pageOf(name)!] as const] : []),
  ]
  const command = commandFor(name, values ?? {}, { version, shown: values === undefined })
  const tool = toolText(name, values ?? {}, version)
  return (
    <div className="every-about">
      <h3>{sayOf(name)}.</h3>
      {more.plain && !beside ? <p>{more.plain}</p> : null}
      <Facts of={facts} />
      {command || tool ? (
        <div className="every-ways">
          <h4>Do the same from</h4>
          {command ? <Way from="Command line" text={command} what="The command" /> : null}
          {tool ? <Way from="Another agent" text={tool} what="The call" /> : null}
        </div>
      ) : null}
      {more.deep ? (
        <Fold>
          <p className="every-deep">{more.deep}</p>
        </Fold>
      ) : null}
    </div>
  )
}

function Waits({ of }: { of: readonly string[] }) {
  return of.length === 1 ? <>Not yet. {of[0]}</> : <>Not yet. {of.join(" ")}</>
}

/** An option and what comes after it. Between the two lines and the name of an option a browser would break it. */
function Options({ of }: { of: string }) {
  const [option] = /^--[\w-]+/.exec(of) ?? []
  return option ? <><span className="every-flag">{option}</span>{of.slice(option.length)}</> : <>{of}</>
}

function Way({ from, text, what }: { from: string; text: string; what: string }) {
  return (
    <div className="every-way">
      <span>{from}</span>
      <code>{text.split(/(?<=\s)(?=--\w)/).map((part, i) => <Options key={i} of={part} />)}</code>
      <IconButton icon={IconCopy} label={`Copy ${what.toLowerCase()}`} onPress={() => void copy(text, what)} />
    </div>
  )
}
