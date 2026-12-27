// Under which addresses customers find the product. A new one needs entries where the domain is from: they stand here exactly
// as they have to be written there.

import { IconCopy, IconWorld } from "@tabler/icons-react"
import { useState } from "react"
import { copy } from "../actions"
import { useNow } from "../format"
import { openPage } from "../ask/confirm"
import { say } from "../ui"
import { Button, IconButton } from "../ui/Button"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { Section } from "../ui/Page"
import { StateWord } from "../ui/StateMark"
import { Became } from "./Became"
import { useAct } from "./read"
import { Sure } from "./Sure"
import { DOMAIN, moment, type Domain, type LivePlace } from "./words"

const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/
/** What somebody copied from the bar of a browser is an address too. */
export const hostIn = (text: string): string | null => {
  const host = text.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "")
  return HOST.test(host) ? host : null
}

export function Addresses({ project, place }: { project: string; place: LivePlace }) {
  const add = useAct("domains.add", project)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const host = hostIn(text)
  const taken = place.domains.some((each) => each.host === host)
  return (
    <Section
      title="Addresses"
      act={
        add.drawn ? (
          <Button kind="bare" off={add.off} onPress={() => (setText(""), setOpen(true))}>
            Add an address…
          </Button>
        ) : null
      }
    >
      {place.domains.length ? (
        <ul className="product-addresses">
          {place.domains.map((domain) => (
            <Address key={domain.host} project={project} place={place} domain={domain} />
          ))}
        </ul>
      ) : (
        <p className="product-quiet">It has no address of its own yet, so visitors from outside do not find it.</p>
      )}
      <Sure
        open={open}
        onClose={() => setOpen(false)}
        title="Add an address"
        name="domains.add"
        input={host && !taken ? { project, place: place.id, host } : null}
        of={add}
        yes={host ? `Add ${host}` : "Add it"}
        says="the new address"
        off={taken ? "It has this address already." : host ? undefined : "Write the address first."}
        onDone={() => say("Added. The entries that it needs stand below it.")}
      >
        <Field label="The address" type="url" first value={text} example="shop.example.com" onChange={setText} says="A domain that is yours. What to enter where it is from stands here after that." wrong={text.trim() && !host ? "That is no address. It is written like this: shop.example.com" : undefined} />
      </Sure>
    </Section>
  )
}

function Address({ project, place, domain }: { project: string; place: LivePlace; domain: Domain }) {
  const now = useNow()
  const check = useAct("domains.check", project)
  const remove = useAct("domains.remove", project)
  const [asked, setAsked] = useState(false)
  const { mark, word } = DOMAIN[domain.state]
  const works = domain.state === "ok"
  return (
    <li>
      <div className="product-address">
        <Icon of={IconWorld} />
        <div>
          {works ? (
            <button type="button" className="text-button" onClick={() => openPage(`https://${domain.host}`)}>
              {domain.host}
            </button>
          ) : (
            <b>{domain.host}</b>
          )}
          <p>
            <StateWord of={mark} says={word} />
          </p>
          {domain.why ? <p className="product-quiet">{domain.why}</p> : null}
          {works && domain.ends ? <p className="product-quiet">Its certificate holds until {moment(domain.ends, now)}.</p> : null}
        </div>
        <span className="product-address-acts">
          {!works && check.drawn ? (
            <Button busy={check.busy} off={check.off} onPress={() => void check.send({ project, place: place.id, host: domain.host }, { says: "looking at the address" })}>
              Look again
            </Button>
          ) : null}
          {remove.drawn ? (
            <Button kind="bare" off={remove.off} onPress={() => setAsked(true)}>
              Take it away…
            </Button>
          ) : null}
        </span>
      </div>
      {!works && domain.records.length ? (
        <div className="product-records">
          <p>Enter this where you have the domain from:</p>
          <table>
            <thead>
              <tr>
                <th scope="col">Kind</th>
                <th scope="col">Name</th>
                <th scope="col">Value</th>
                <th scope="col">
                  <span className="sr-only">Copy</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {domain.records.map(({ type, name, value }) => (
                <tr key={`${type}-${name}-${value}`}>
                  <td>{type}</td>
                  <td>{name}</td>
                  <td>{value}</td>
                  <td>
                    <IconButton icon={IconCopy} label={`Copy ${value}`} onPress={() => void copy(value, "The value")} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <Became of={check.now} />
      <Sure open={asked} onClose={() => setAsked(false)} title={`Take ${domain.host} away?`} name="domains.remove" input={{ project, place: place.id, host: domain.host }} of={remove} yes="Take it away" says="taking the address away" onDone={() => say("The address is taken away")} />
    </li>
  )
}
