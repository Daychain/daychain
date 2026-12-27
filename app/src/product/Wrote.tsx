// What the product wrote while it ran. It is the text of a stranger: lines to read and nothing else.

import { IconSearch } from "@tabler/icons-react"
import { useState } from "react"
import { useLine } from "./log"
import { Unread } from "../people/Unread"
import { Button } from "../ui/Button"
import { Field } from "../ui/Field"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { LastHeard } from "../ui/Trouble"
import { When } from "../ui/When"
import type { LivePlace } from "./words"

export function Wrote({ project, place }: { project: string; place: LivePlace }) {
  const [text, setText] = useState("")
  const [find, setFind] = useState("")
  const [list, more] = useLine(project, place.id, find)
  return (
    <Section title="What it wrote" says="The newest first. Keys and passwords are taken out.">
      <div className="product-find">
        <Field label="Find in it" bare icon={IconSearch} type="search" example="Find a word, and press Enter" value={text} onChange={(to) => (setText(to), to || setFind(""))} onEnter={() => setFind(text.trim())} />
      </div>
      {list.is === "loading" ? (
        <Loading shape="list" what="What it wrote" />
      ) : list.is === "failed" ? (
        <Unread title="What it wrote could not be read" why={list.why} holds="Your product itself." />
      ) : (
        <>
          {list.is === "old" ? <LastHeard at={list.at} /> : null}
          {list.data.items.length ? (
            <ol className="set-log product-log" tabIndex={0} aria-label="What it wrote">
              {list.data.items.map(({ at, service, text: line }, i) => (
                <li key={`${at}-${i}`}>
                  <When at={at} withTime /> <b>{service}</b> <span dir="auto">{line}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="product-quiet">{find ? `Nothing with “${find}” was written.` : "It wrote nothing yet."}</p>
          )}
          {list.data.more ? (
            <Button kind="bare" onPress={more}>
              Show older ones
            </Button>
          ) : null}
        </>
      )}
    </Section>
  )
}
