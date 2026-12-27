import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { callsOf, useChange, type Ask } from "../calls"
import type { Factory } from "../factory"
import { inApp } from "../../../shell/ui/calls"
import { FactoryContext, useFactory } from "../here"
import { useWayToYes } from "../native/way"
import { sayYes } from "../native/yes"
import { BrandMark } from "../ui/BrandMark"
import { Button } from "../ui/Button"
import { Facts } from "../ui/Facts"
import { Sheet } from "../ui/Sheet"
import { SAY } from "../words"
import { useName } from "./name"
import { factsOf } from "./Request"
import { ASK } from "./words"
import "../styles/ask.css"
import "../styles/window.css"

/** The oldest request of this window that waits for a yes, at any of these factories. */
function useOwnAsk(factories: readonly Factory[]): { factory: Factory; ask: Ask } | null {
  const [subscribe, get] = useMemo(() => {
    let last: { factory: Factory; ask: Ask } | null = null
    return [
      (tell: () => void) => {
        const stops = factories.map((factory) => callsOf(factory).asks.subscribe(tell))
        return () => stops.forEach((stop) => stop())
      },
      () => {
        for (const factory of factories) {
          const [ask] = callsOf(factory).asks.get()
          if (ask) return last?.ask === ask && last.factory === factory ? last : (last = { factory, ask })
        }
        return (last = null)
      },
    ] as const
  }, [factories])
  return useSyncExternalStore(subscribe, get)
}

/**
 * Something that was pressed in the app and needs one more look: less protection, a key, rights for somebody. It is there once
 * for the whole app. In the app the window of the system opens at once, and a no in it takes the request back. The window of
 * the page comes where that is not possible. The yes is never given in it, because a page can press its own buttons: it leads
 * to where the yes is proven, and closes when an answer was given there.
 */
export function SystemAsk({ factories }: { factories: readonly Factory[] }) {
  const own = useOwnAsk(factories)
  const [left, setLeft] = useState<string | null>(null)
  if (!own || left === own.ask.id) return null
  return (
    <FactoryContext value={own.factory}>
      <Asks key={own.ask.id} ask={own.ask} onLeave={() => setLeft(own.ask.id)} />
    </FactoryContext>
  )
}

type Props = { ask: Ask; onLeave: () => void }

function Asks({ ask, onLeave }: Props) {
  const factory = useFactory()
  const back = useChange("asks.withdraw")
  /** Null: the window of the system is open, or it is not known yet whether it can be. */
  const [why, setWhy] = useState<string | null>(inApp() ? null : "")
  const began = useRef(!inApp())
  useEffect(() => {
    if (began.current) return
    began.current = true
    void sayYes(factory, ask).then((end) => {
      if (end.is === "not") return void back.send({ ask: ask.id }, { says: "your no" }).then((now) => now.is !== "done" && setWhy(""))
      if (end.is === "wrong" || end.is === "cannot") setWhy(end.is === "wrong" ? end.why : "")
      // After a yes it goes by itself, as soon as the factory has said what came of it.
    })
  }, [])
  return why === null ? null : <OnPage ask={ask} onLeave={onLeave} why={why} />
}

function OnPage({ ask, onLeave, why }: Props & { why: string }) {
  const name = useName()
  const back = useChange("asks.withdraw")
  const [went, setWent] = useState(false)
  const { button, more, here } = useWayToYes(ask, { onOpen: () => setWent(true), why })
  const [ends, setEnds] = useState(false)
  // It ends by itself, and then the window goes with the request. This only takes the button away in time.
  useEffect(() => {
    const timer = setTimeout(() => setEnds(true), Math.min(Math.max(0, ask.ends - Date.now()), 2 ** 31 - 1))
    return () => clearTimeout(timer)
  }, [ask.ends])
  // Closing it, Escape and a press beside it take the request back. None of them is ever a yes. A second one leaves in any
  // case: nobody is held in a window because the line is slow, and a request that stays open ends by itself.
  const asked = useRef(false)
  const no = (): void => {
    if (asked.current) return onLeave()
    asked.current = true
    void back.send({ ask: ask.id }, { says: "your no" })
  }
  const title = ask.does.length === 1 ? ask.does[0]! : "Do you want all of this?"
  return (
    <Sheet open onClose={no} side="center" label={title} className="system-window ask-window" urgent>
      <p className="system-from">
        <BrandMark />
        <span>{name} asks you</span>
      </p>
      <div className="system-inside">
        <h2>{title}</h2>
        <Facts of={factsOf(ask, "You, in this app").filter(([is]) => ask.does.length > 1 || is !== "What happens")} />
        {here ? null : (
          <p className="system-code">
            <span>Only when this code stands there as well</span>
            <strong>{ask.code}</strong>
          </p>
        )}
        {more}
        {back.now.is === "no" || back.now.is === "lost" ? (
          <p className="ask-news" role="alert">
            <b>It could not be taken back.</b> Nothing happens without your yes, and it ends by itself.
          </p>
        ) : null}
        <div className="buttons buttons-apart">
          {/* The focus is here: an Enter that was meant for something else changes nothing. */}
          <Button onPress={no} first>
            {back.now.is === "no" || back.now.is === "lost" ? SAY.close : SAY.notNow}
          </Button>
          {ends ? null : button}
        </div>
        <p className="system-only" role="status">
          {went ? "This window closes as soon as you have answered there. " : here ? "Your yes is asked in a window of the app, and macOS finds out that it is you. " : button ? "You give your yes on a page of the factory itself, and show there that it is you. " : ""}
          {ASK.noYes}
        </p>
      </div>
    </Sheet>
  )
}
