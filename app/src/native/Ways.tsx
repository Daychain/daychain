// In the settings, on the page about protection: how you say yes at this factory, on which devices, and what to do when one is lost.

import { IconDeviceLaptop, IconFingerprint } from "@tabler/icons-react"
import { useState } from "react"
import { useCan, useChange, useRead, wordsOf } from "../calls"
import { useFactory } from "../here"
import { Button, Buttons } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { ErrorLine } from "../ui/Rows"
import { When } from "../ui/When"
import { lost, useAppKey, type Way } from "./key"
import { openNewPasskey, pageOf } from "./page"
import { LetIn } from "./way"

const NOTHING = {} as const
const KIND: Record<Way["kind"], string> = { app: "The app", passkey: "Passkey", word: "Word" }
const TITLE = "How you say yes"

export function Ways() {
  const factory = useFactory()
  const app = useAppKey(factory)
  const can = useCan("proofs.list")
  const got = useRead("proofs.list", can === "yes" || can === "away" ? NOTHING : null)
  const [news, setNews] = useState("")
  const [busy, setBusy] = useState(false)
  const mine = "card" in app ? app.card.id : null
  const work = async (what: () => Promise<string | null>): Promise<void> => {
    setBusy(true)
    setNews((await what()) ?? "")
    setBusy(false)
  }
  if (can === "no" || can === "role") return null
  if (got.is === "failed")
    return (
      <Section title={TITLE}>
        <ErrorLine message={wordsOf(got.why, factory.seat.get().name).what} />
      </Section>
    )
  if (!got.data)
    return (
      <Section title={TITLE}>
        <Loading shape="list" what="your ways to say yes" />
      </Section>
    )
  const ways = got.data.items
  const live = ways.filter(({ counts }) => !counts)
  return (
    <Section title={TITLE} says="Some things only you can decide. With these you show that it is you, and not a program that uses your sign-in.">
      {ways.length ? (
        <RowList label={TITLE}>
          {ways.map((way) => (
            <OneWay key={way.id} way={way} mine={way.id === mine} last={!way.counts && live.length === 1} />
          ))}
        </RowList>
      ) : (
        <p className="set-news">You have none yet. The first one is made here.</p>
      )}
      {app.is === "stranger" ? <LetIn others={app.others} card={app.card} gone={false} /> : null}
      {app.is === "not" ? <p className="set-news">This app cannot be one of them: {app.why}</p> : null}
      <Buttons>
        {pageOf(factory) ? (
          <Button busy={busy} onPress={() => void work(() => openNewPasskey(factory))}>
            Add a passkey for a browser…
          </Button>
        ) : null}
        {app.is === "stranger" ? (
          <Button kind="bare" busy={busy} onPress={() => void work(() => lost(factory))}>
            All of these are lost
          </Button>
        ) : null}
      </Buttons>
      {app.is === "stranger" ? <p className="set-news">When all of these are lost, this app can take their place after one day. Everybody who still has one can stop it until then.</p> : null}
      {news ? <ErrorLine message={news} /> : null}
    </Section>
  )
}

function OneWay({ way, mine, last }: { way: Way; mine: boolean; last: boolean }) {
  const factory = useFactory()
  const gone = useChange("proofs.remove")
  const why = gone.now.is === "no" || gone.now.is === "lost" ? wordsOf(gone.now.why, factory.seat.get().name).what : ""
  const since = way.counts ? (
    <>
      Somebody said that all your ways are lost. It counts from <When at={way.counts} withTime />
    </>
  ) : (
    <>
      Since <When at={way.made} />
      {way.used ? (
        <>
          , used <When at={way.used} withTime />
        </>
      ) : (
        ", not used yet"
      )}
    </>
  )
  return (
    <Row
      lead={<Icon of={way.kind === "app" ? IconDeviceLaptop : IconFingerprint} />}
      title={`${KIND[way.kind]}, “${way.name}”${mine ? ", this one" : ""}`}
      says={why ? <span role="alert">{why}</span> : since}
      end={last ? "Your only one" : undefined}
      act={
        last ? undefined : (
          <Button kind="bare" busy={gone.busy} onPress={() => void gone.send({ id: way.id }, { says: "taking it away" })}>
            {way.counts && !mine ? "It was not me" : "Take away"}
          </Button>
        )
      }
    />
  )
}
