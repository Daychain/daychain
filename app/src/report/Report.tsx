// "Report a problem with Daychain": your words, a picture of the page that you see first, and what goes along. What the
// window shows is what is sent, because both come from the same letter.

import { useEffect, useId, useMemo, useState } from "react"
import { call, can as appCan, inApp } from "../../../shell/ui/calls"
import { secretsIn } from "../../../engine/src/secrets"
import { copy } from "../actions"
import { offWhileAway, useRead, useStatus } from "../calls"
import { FactoryContext, useFactory } from "../here"
import { useSeen } from "../home/places"
import { useAct } from "../improve/read"
import { saveAs } from "../native"
import { useTabDraft } from "../remember"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Fold } from "../ui/Facts"
import { StateMark } from "../ui/StateMark"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { Cover } from "./Cover"
import { pageOf, throughOf, windowOf } from "./facts"
import { cleanLines, factLines, letterOf, ROOM, type Letter } from "./letter"
import { lookAt, type Look } from "./look"
import { fileOf, NO_COVERS, type Covers } from "./paint"
import { coveredIn, Shot } from "./Shot"
import { hide } from "./state"
import { useWhere, type Kind } from "./where"
import "../styles/report.css"

const KINDS = [{ id: "fault", name: "Not right" }, { id: "wish", name: "A wish" }] as const
const NEVER = ["Your code", "Names of customers", "Keys and passwords", "What you wrote elsewhere"]
const KEY = "This looks like a key or a password. Take it out first: nothing was sent, and nothing leaves with it in."

const NOTHING = {} as const

/** The page as it stood when the flag was pressed. Null: it could not be read, and the report goes without a picture. */
function takeLook(): Look | null {
  try {
    const root = document.getElementById("root")
    return root && lookAt(root)
  } catch (why) {
    console.error("No picture could be made of this page.", why)
    return null
  }
}

/** What the app wrote down about itself. Only the desktop app has such lines. */
function useOwnLines(): readonly string[] {
  const { seen } = useSeen()
  const [lines, setLines] = useState<readonly string[]>([])
  useEffect(() => {
    const ask = async (): Promise<void> => {
      if (inApp() && (await appCan("problem_facts"))) setLines((await call("problem_facts", NOTHING)).lines)
    }
    ask().catch((why: unknown) => console.error("The app did not tell its lines.", why))
  }, [])
  return useMemo(() => cleanLines(lines, seen.flatMap(({ name, status }) => [name, ...(status.data?.projects ?? []).map((project) => project.name)])).slice(-60), [lines, seen])
}

function Tick({ on, onTurn, name, says }: { on: boolean; onTurn: (on: boolean) => void; name: string; says: string }) {
  return (
    <label className="report-tick">
      <input type="checkbox" className="check" checked={on} onChange={(event) => onTurn(event.target.checked)} />
      <span>
        <b>{name}</b>
        <span className="report-quiet">{says}</span>
      </span>
    </label>
  )
}

export function Report() {
  const factory = useFactory()
  const to = useWhere()
  const about = useRead("factory.about", NOTHING).data
  const own = useOwnLines()
  const field = useId()
  const [words, setWords] = useTabDraft("report")
  const [kind, setKind] = useState<Kind>("fault")
  const [look] = useState(takeLook)
  const [page] = useState(() => pageOf(factory))
  const [covers, setCovers] = useState<Covers>(NO_COVERS)
  /** Null: nobody said it, so it is as fits to where the report goes. */
  const [ticked, setTicked] = useState<boolean | null>(null)
  const [withLines, setWithLines] = useState(false)
  const [covering, setCovering] = useState(false)

  const picture = look !== null && (ticked ?? to.is === "yourself")
  const facts = { version: about?.version ?? null, through: throughOf(), page, window: windowOf(), lines: withLines ? own : [] }
  const letter = letterOf(words, kind, facts)
  const stops = !words.trim() ? "Say in a few words what it is." : secretsIn(letter.text).length ? KEY : letter.text.length > ROOM ? "That is more than a report can hold. Shorten it." : undefined

  async function keepPicture(): Promise<void> {
    try {
      // `saveAs` takes a file as well as a text. Its form says only text, as long as nothing else was ever kept.
      const name = look && (await saveAs("Daychain report.png", (await fileOf(look, covers)) as unknown as string))
      if (name) say(`Kept as ${name}`)
    } catch (why) {
      say(why instanceof Error ? why.message : "The picture could not be kept")
    }
  }

  if (covering && look)
    return (
      <Window key="picture" open onClose={() => setCovering(false)} title="The picture of this page" foot={<Buttons><Button kind="main" onPress={() => setCovering(false)}>That is how it may be seen</Button></Buttons>}>
        <Cover look={look} covers={covers} page={page} onChange={setCovers} />
      </Window>
    )

  const never = <Button kind="bare" onPress={hide}>{SAY.neverMind}</Button>
  const foot =
    to.is === "factory" ? (
      <FactoryContext.Provider value={to.factory}>
        <SendIt to={to.project} letter={letter} off={stops} name={to.name} onDone={async () => (picture && (await keepPicture()), setWords(""), hide(), say("Sent. You find it under “What I said”"))}>
          {never}
        </SendIt>
      </FactoryContext.Provider>
    ) : (
      <Buttons>
        <Button kind="main" off={to.is === "looking" ? "The app is finding out where it goes." : stops} onPress={() => void copy(letter.text, "The report")}>
          Copy the text
        </Button>
        {picture ? <Button onPress={() => void keepPicture()}>Keep the picture…</Button> : null}
        {never}
      </Buttons>
    )

  return (
    <Window key="report" open onClose={hide} title="Report a problem with Daychain" foot={foot}>
      <div className="report">
        <p className="report-lead">
          Something in this app is not right, or you miss something.{" "}
          {to.is === "factory" ? `It goes to ${to.name}, where Daychain itself is worked on, and you see what became of it under “What I said”.` : to.is === "yourself" ? `${to.silent.length ? "" : "No factory of yours works on Daychain itself. "}Nothing is sent from here: copy it, and send it to whoever looks after Daychain for you.` : ""}
        </p>
        {to.is === "yourself" && to.silent.length ? (
          <p className="report-quiet report-silent">
            <StateMark of="away" quiet />
            {to.silent.join(" and ")} did not answer. It may be the one that takes reports about Daychain.
          </p>
        ) : null}
        <div className="report-words">
          <label htmlFor={field}>What happened, and what did you expect?</label>
          <Segments<Kind> label="What it is" of={KINDS} value={kind} onChoose={setKind} />
          <textarea id={field} className="field" rows={4} data-first="" value={words} onChange={(event) => setWords(event.target.value)} aria-describedby={secretsIn(words).length ? `${field}-key` : undefined} />
          {secretsIn(words).length ? (
            <p id={`${field}-key`} className="field-wrong" role="alert">
              {KEY}
            </p>
          ) : null}
        </div>
        {look ? (
          <>
            <Tick on={picture} onTurn={setTicked} name="With a picture of this page" says={to.is === "factory" ? "It is kept as a file on this computer, because the factory cannot take pictures yet." : "You see it first, and can cover parts of it."} />
            {picture ? (
              <div className="report-small">
                <button type="button" className="report-look" aria-label="Look at the picture in large, and cover parts of it" onClick={() => setCovering(true)}>
                  <Shot look={look} covers={covers} page={page} />
                </button>
                <span>
                  <Button kind="link" onPress={() => setCovering(true)}>
                    Look closer, or cover parts
                  </Button>
                  <span className="report-quiet">{coveredIn(look, covers)} lines are covered already.</span>
                </span>
              </div>
            ) : null}
          </>
        ) : null}
        {own.length ? <Tick on={withLines} onTurn={setWithLines} name="With the last lines of the app itself" says={`${own.length} lines about its windows and its service. You can read them below.`} /> : null}
        <div className="report-lists">
          <div>
            <h3>Goes along</h3>
            <ul>
              <li>{picture && to.is === "yourself" ? "Your words, and the picture" : "Your words"}</li>
              {factLines(facts).map((line) => (
                <li key={line}>{line}</li>
              ))}
              {withLines ? <li>{own.length} lines of the app itself</li> : null}
              {to.is === "factory" ? <li>Your name, as {to.name} knows you</li> : null}
            </ul>
          </div>
          <div>
            <h3>Never goes along</h3>
            <ul>
              {NEVER.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {covers.shown.size ? <p className="report-quiet">In the picture you uncovered {covers.shown.size === 1 ? "one line" : `${covers.shown.size} lines`} yourself.</p> : null}
          </div>
        </div>
        <Fold name="Read it as it is sent, letter for letter">
          <pre className="report-letter" tabIndex={0} aria-label="The report">
            {letter.text}
          </pre>
        </Fold>
      </div>
    </Window>
  )
}

/** It has the calls of the factory that gets the report, which is not always the one on the screen. */
function SendIt({ to, letter, name, off, onDone, children }: { to: string; letter: Letter; name: string; off?: string; onDone: () => Promise<void>; children: React.ReactNode }) {
  const { send, busy, now, why } = useAct("signals.report", to)
  const away = useStatus().is === "away"
  const go = async (): Promise<void> => {
    if ((await send({ project: to, about: "daychain", ...letter }, { says: "your report" })).is === "done") await onDone()
  }
  return (
    <>
      {why ? (
        <p className="field-wrong report-foot-says" role="alert">
          {why.what} {why.now}
        </p>
      ) : now.is === "unsure" ? (
        <p className="report-quiet report-foot-says" role="status">
          We do not know yet if your report arrived. It is being found out.
        </p>
      ) : null}
      <Buttons>
        <Button kind="main" busy={busy} off={away ? offWhileAway(name) : off} onPress={() => void go()}>
          Send it
        </Button>
        {children}
      </Buttons>
    </>
  )
}
