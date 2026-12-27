// The way to a yes, wherever something waits for one: in the app one press and the window of the system, in a browser the page of the factory. A command
// in a terminal is there for who likes it, and never the only way as long as there is another.

import { useEffect, useState, type ReactNode } from "react"
import { copy } from "../actions"
import { confirmCommand, confirmPage, openPage, whereOf } from "../ask/confirm"
import { inApp as inTheApp } from "../../../shell/ui/calls"
import { callsOf, useRead, wordsOf, type Ask } from "../calls"
import type { Factory } from "../factory"
import { useFactory } from "../here"
import { Button } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { listed, lookKey, lost, nameOfWay, useAppKey, type AppKey, type Card, type Way } from "./key"
import { openNewPasskey } from "./page"
import { sayYes } from "./yes"

const NOTHING = {} as const
const LOOK_MS = 2_000

export type WayToYes = {
  /** The one thing to press. Null when it cannot be done here at all, and then `more` says where. */
  button: ReactNode
  /** What went wrong, where else it can be done, and the command. */
  more: ReactNode
  /** The button opens the window of the system. Then nobody has to compare a code. */
  here: boolean
}

/** `onOpen` hears that the person is at another place now. `why`: what went wrong before this was drawn. */
export function useWayToYes(ask: Ask, { onOpen, why = "" }: { onOpen?: () => void; why?: string } = {}): WayToYes {
  const factory = useFactory()
  const key = useAppKey(factory)
  const { data: known } = useRead("proofs.list", NOTHING)
  const [busy, setBusy] = useState(false)
  const [news, setNews] = useState(why)
  /** The page for the first passkey is open somewhere else, and nothing tells this window what is done there. */
  const [making, setMaking] = useState(false)
  useEffect(() => void (key.is === "unknown" && lookKey(factory)), [factory, key.is])

  const inApp = key.is === "ready"
  const passkey = !known || known.items.some(({ kind, counts }) => kind === "passkey" && !counts)
  const waits = making && !passkey
  useEffect(() => {
    if (!waits) return
    const again = setInterval(() => callsOf(factory).reads.look("proofs.list", NOTHING), LOOK_MS)
    return () => clearInterval(again)
  }, [factory, waits])
  const page = confirmPage(ask, whereOf(factory))
  const command = confirmCommand(ask)

  const work = async (what: () => Promise<string | null>): Promise<void> => {
    if (busy) return
    setBusy(true)
    setNews("")
    setNews((await what()) ?? "")
    setBusy(false)
  }
  const button = inApp ? (
    <Button kind="main" busy={busy} onPress={() => void work(() => sayYes(factory, ask).then((end) => (end.is === "wrong" ? end.why : null)))}>
      Say yes…
    </Button>
  ) : key.is === "unknown" ? null : page && passkey ? (
    <Button
      kind="main"
      onPress={() => {
        openPage(page)
        onOpen?.()
      }}
    >
      Go on to your yes…
    </Button>
  ) : page && key.is !== "stranger" ? (
    // Where the app has to be let in first, a passkey needs the same yes, and letting the app in is the shorter way.
    <Button kind="main" busy={busy} onPress={() => void work(() => openNewPasskey(factory, ask.code).then((no) => (setMaking(no === null), no)))}>
      Make a passkey for {inTheApp() ? "your" : "this"} browser…
    </Button>
  ) : null

  return {
    button,
    here: inApp,
    more: (
      <>
        {news ? (
          <p className="ask-news" role="alert">
            <b>That did not work.</b> {news}
          </p>
        ) : null}
        <Elsewhere app={key} ask={ask} page={page} passkey={passkey} known={known?.items ?? []} />
        {command ? (
          <Fold name="In a terminal, on the computer of the factory">
            {/* On a server nobody is signed in at a terminal yet, and the command alone only says so. */}
            <p className="ask-elsewhere">
              A sign-in comes first, where that terminal has none. On a server: get a code with <code>sudo daychain server:invite</code>, then give it to <code>sudo daychain sign-in</code>.
            </p>
            <p className="ask-command">
              <code>{command}</code>
              <Button kind="bare" onPress={() => void copy(command, "The command")}>
                Copy
              </Button>
            </p>
          </Fold>
        ) : null}
      </>
    ),
  }
}

/** Where else the yes can be given, when it is not one press here. */
function Elsewhere({ app, ask, page, passkey, known }: { app: AppKey; ask: Ask; page: string | null; passkey: boolean; known: readonly Way[] }) {
  if (app.is === "ready" || app.is === "unknown") return null
  const stranger = app.is === "stranger"
  // One with the name of this Mac is this app from before, most of the time. Nobody is sent there without a word about that.
  const apps = known.filter(({ kind, name, counts }) => kind === "app" && !counts && !(stranger && name === app.card.name))
  return (
    <>
      {stranger ? <LetIn others={app.others} card={app.card} lead={!page || !passkey} /> : app.is === "not" ? <p className="ask-elsewhere">The app cannot say yes for you here: {app.why}</p> : null}
      {app.is === "late" ? <p className="ask-elsewhere">This app can say yes for you when one day has passed since you said that your other ways are lost.</p> : null}
      {page && !passkey && !stranger ? <p className="ask-elsewhere">With a passkey you say yes in {inTheApp() ? "your" : "this"} browser. You make it once{apps.length ? ", and say yes to it in the app" : ""}.</p> : null}
      {apps.length ? (
        <p className="ask-elsewhere">
          It waits in {listed(apps.map(nameOfWay))} as well. It is the one with the code {ask.code}.
        </p>
      ) : null}
    </>
  )
}

/** This app is new to a factory where you say yes in another way already. That way lets it in, once, or it is gone. */
export function LetIn({ others, card, lead = false, gone = true }: { others: readonly Way[]; card: Card; /** It is the one thing to press here. */ lead?: boolean; /** Where the step for lost ways stands beside it, it is not told twice. */ gone?: boolean }) {
  const factory = useFactory()
  const [code, setCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [news, setNews] = useState("")
  // A Mac that was set up anew has its old name. The person means that one first, and it is often the one that is gone.
  const same = others.filter(({ kind, name }) => kind === "app" && name === card.name)
  const ways = [...same, ...others.filter((way) => !same.includes(way))]
  return (
    <div className="ask-elsewhere">
      <p>
        This app on “{card.name}” cannot say yes for you here yet. You let it in once, with {listed(ways.map(nameOfWay), "or")}. After that it is one press.
        {same.length ? ` “${card.name}” is the name of this Mac as well. If that was this app, before it was taken off and put back, it cannot say yes any more.` : ""}
      </p>
      <Button
        kind={lead ? "main" : undefined}
        busy={busy}
        onPress={() => {
          setBusy(true)
          void letIn(factory, (ask) => setCode(ask.code)).then((why) => {
            setNews(why ?? "")
            setCode(null)
            setBusy(false)
          })
        }}
      >
        Let this app in…
      </Button>
      {code ? <p role="status">It waits for your yes there. It is the one with the code {code}. As soon as you have said it, this goes on by itself.</p> : null}
      {news ? <p role="alert">{news}</p> : null}
      {gone ? <Gone of={ways} /> : null}
    </div>
  )
}

/** The way out when nobody can say yes with the others any more. Without it here a person stands in front of a Mac that they sold. */
function Gone({ of: ways }: { of: readonly Way[] }) {
  const factory = useFactory()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [news, setNews] = useState("")
  const one = ways.length === 1
  if (!open)
    return (
      <Button kind="bare" onPress={() => setOpen(true)}>
        {!one ? "All of them are gone…" : ways[0]!.kind === "app" ? "That Mac is gone…" : "It is lost…"}
      </Button>
    )
  return (
    <>
      <p>
        This app can take {one ? "its" : "their"} place, after one day. Until then everybody who still has {one ? "it" : "one of them"} can stop that.
      </p>
      <Button
        busy={busy}
        onPress={() => {
          setBusy(true)
          void lost(factory).then((why) => {
            setNews(why ?? "")
            setBusy(false)
          })
        }}
      >
        Take {one ? "its" : "their"} place
      </Button>
      {news ? <p role="alert">{news}</p> : null}
    </>
  )
}

/** Asks for it, and waits for the yes of another way. `onAsk` hears which request waits there. A sentence when it did not come. */
export async function letIn(factory: Factory, onAsk?: (ask: Ask) => void): Promise<string | null> {
  const key = await lookKey(factory)
  if (key.is === "ready" || key.is === "none") return null
  if (key.is === "not") return key.why
  if (key.is === "unknown") return "The factory does not answer. Try it again in a moment."
  const { card } = key
  const sent = await callsOf(factory).change("proofs.add", { kind: "app", name: card.name, answer: card.key }, { says: "the key of this app" })
  const heard = sent.got === "unsure" ? await sent.end : sent
  if (heard.got === "ask") onAsk?.(heard.ask)
  const end = heard.got === "ask" ? await heard.end : heard
  await lookKey(factory)
  return end.got === "no" || end.got === "lost" ? wordsOf(end.why, factory.seat.get().name).what : null
}
