// What calls you, when it is quiet, and on which way it comes.

import { lazy, Suspense } from "react"
import { useName } from "../ask/name"
import { useCalls } from "../calls"
import { native } from "../native"
import { useOpen } from "../place"
import { troubleOf } from "../start/trouble"
import { useStore } from "../store"
import { Button } from "../ui/Button"
import { Switch } from "../ui/Choices"
import { Loading } from "../ui/Loading"
import { PageHead, Section } from "../ui/Page"
import { TroubleCard } from "../ui/Trouble"
import { AlertRow, ALERTS, QuietRow, useAlerts } from "./alerting"
import { Entries } from "./Entries"
import { Line, Lines } from "./Line"

/** Only a page in a browser needs it. */
const BrowserCalls = lazy(() => import("../native/BrowserCalls"))

const WAYS = {
  app: { title: "In the app", says: "With a message of the system while the app is not in front." },
  browser: { title: "In a browser", says: "While a page of the factory is open in it." },
  mail: { title: "By mail", says: "For when nothing of Daychain is open." },
  webhook: { title: "To another program", says: "It is called with what happened." },
} as const

export function Alerts() {
  const { reads } = useCalls()
  const name = useName()
  const { rules, send, off } = useAlerts()
  const open = useOpen()
  const inApp = useStore(native, (state) => state.on)
  return (
    <>
      <PageHead title="Alerts" says="You are told about what is yours, and about what is finished or broken. Never about work that goes on by itself." />
      {rules.is === "failed" ? (
        <TroubleCard inside title="What you are told about could not be read" {...troubleOf(rules.why, name, "You are told as before.")} onRetry={() => reads.again()} />
      ) : rules.is === "loading" ? (
        <Loading shape="list" what="What you are told about" />
      ) : (
        <>
          <Lines label="What you are told about">
            {ALERTS.map(({ kind }) => (
              <AlertRow key={kind} kind={kind} />
            ))}
            <QuietRow />
          </Lines>
          <Section title="Where it reaches you">
            <Lines label="Where it reaches you">
              {rules.data.ways.map(({ way, on, to }) => (
                <Line key={way} title={WAYS[way].title} says={WAYS[way].says} from={[to]}>
                  <Switch label={WAYS[way].title} on={on} off={off} onTurn={(next) => send({ way, on: next })} />
                </Line>
              ))}
            </Lines>
          </Section>
        </>
      )}
      {inApp ? (
        <Lines label="On this Mac">
          <Line title="What macOS shows, and with which sound" says="Every Mac has its own rules for the messages of the app, also its own quiet hours.">
            <Button onPress={() => open("setting:machine")}>Open This computer</Button>
          </Line>
        </Lines>
      ) : (
        <Suspense fallback={null}>
          <BrowserCalls />
        </Suspense>
      )}
      <Entries page="alerts" title="Later" />
    </>
  )
}
