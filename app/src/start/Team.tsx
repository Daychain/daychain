// The third step: who the team is, how much it asks, and the yes to what it may do. Nothing works before that yes. It is
// given in the window of the factory and not here, because a page can press its own buttons.

import { useEffect, useRef, useState } from "react"
import { useCalls, useCan, useChange, useRead, useStatus, type Output } from "../calls"
import { whileAway } from "../ask/words"
import { useName } from "../ask/name"
import { AgentFace } from "../ui/Faces"
import { Button } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Loading } from "../ui/Loading"
import { StateMark } from "../ui/StateMark"
import { Tag } from "../ui/Tag"
import { TroubleCard } from "../ui/Trouble"
import { SAY } from "../words"
import { useBegun, type Preset } from "./begun"
import { useModels } from "./Models"
import { crewOf } from "./crew"
import { Goes, Shape, useWhy, whyNot, Wrong } from "./Shape"
import { troubleOf } from "./trouble"

const PRESETS: readonly { id: Preset; title: string; says: string }[] = [
  { id: "careful", title: "Show me everything", says: "You agree on what done means, and you see every finished change before it goes in." },
  { id: "balanced", title: "Ask me what is mine to decide", says: "You agree on what done means. Finished and proven work then goes in by itself." },
  { id: "hands-off", title: "Go ahead", says: "They begin without asking, also with reports from outside, and finished work goes in by itself." },
]

export function Team({ project, onBack, onGo, onModels }: { project: string; onBack: () => void; onGo: () => void; onModels: () => void }) {
  const name = useName()
  const [begun, set] = useBegun()
  const it = useRead("projects.get", { project })
  const found = useRead("projects.found", { project })
  const rules = useRead("approvals.get", found.data?.hasFactory ? { project } : null)
  const setup = useChange("projects.setup")
  const wrong = useWhy(setup.now)
  const maySetUp = useCan("projects.setup", project)
  const { chosen } = useModels()
  const calls = useCalls()
  const away = useStatus().is === "away"
  const works = !!it.data?.can.includes("goals.create")

  // The yes is given in another window, or by somebody else. When it counts, the way goes on by itself.
  const asked = useRef(false)
  const next = useRef(onGo)
  next.current = onGo
  useEffect(() => void (works && asked.current && next.current()), [works])

  const why = whyNot(it, found, rules)
  if (!it.data || !found.data || (found.data.hasFactory && !rules.data))
    return (
      <Shape at="team" title="Meet your team" says="They work at the same time, read each other's work, and tell you what they did in plain words." back={{ go: onBack }}>
        {why ? <TroubleCard inside title="How far it is could not be read" {...troubleOf(why, name, "The project is there, and nothing of it is lost.")} onRetry={calls.tryNow} /> : <Loading shape="list" what="The team" />}
      </Shape>
    )

  asked.current ||= !works && found.data.hasFactory
  if (!works && found.data.hasFactory) return <Rules project={project} of={rules.data!} onBack={onBack} />

  const write = (): void => {
    if (!chosen) return
    const { check, start } = begun
    void setup.send(
      { project, about: begun.about || it.data!.name, preset: begun.preset, dayUsd: begun.dayUsd, maker: chosen.maker.id, judge: chosen.judge?.id ?? null, ...(check.trim() ? { check: check.trim() } : {}), ...(start.trim() ? { start: start.trim() } : {}) },
      { says: "how the team works" },
    )
  }
  const off = away ? whileAway(name) : maySetUp === "role" ? "An owner of this factory answers this." : chosen ? undefined : "One model has to be able to work first."
  return (
    <Shape
      at="team"
      title="Meet your team"
      says="They work at the same time, read each other's work, and tell you what they did in plain words. You can write to every one of them."
      back={{ go: onBack }}
      on={works ? { name: "Go on", go: onGo } : { name: "Go on", go: write, busy: setup.busy, off }}
    >
      <Crew project={project} known={found.data.hasFactory} />
      <p className="start-note">
        <StateMark of="done" quiet />
        <span>Nobody signs their own work. Whether something is proven is counted from what was seen, and nobody can be talked into it.</span>
      </p>
      {works ? null : (
        <section className="start-part" aria-label="How much do they ask you?">
          <h2>How much do they ask you?</h2>
          <Choices label="How much do they ask you?" value={begun.preset} onChoose={(preset) => set({ preset: preset as Preset })} of={PRESETS.map((each) => (each.id === "balanced" ? { ...each, tag: <Tag>{SAY.advised}</Tag> } : each))} off={setup.busy} />
          <p>The law, promises to customers, who may see data, weaker protection and going live always wait for you.</p>
        </section>
      )}
      {!works && !chosen ? <Wrong what="No model can work at this moment." act={<Button onPress={onModels}>Look at the models</Button>} /> : null}
      {wrong ? <Wrong {...wrong} /> : null}
    </Shape>
  )
}

/** Who is in the team, one of each kind. A project that is not set up has no parts yet, and gets the ones that Daychain comes with. */
function Crew({ project, known }: { project: string; known: boolean }) {
  const parts = useRead("parts.list", known ? { project, kind: "worker", limit: 100 } : null)
  const crew = crewOf(parts.data?.items ?? null)
  return (
    <ul className="start-crew">
      {crew.map(({ id, name, does }) => (
        <li key={id}>
          <AgentFace id={id} name={name} state="idle" size="x" quiet />
          <b>{name}</b>
          <span>{does}</span>
        </li>
      ))}
    </ul>
  )
}

/** Looked at this often until the team can begin. No event says so when it is ready later than its project. */
const LOOK_MS = 1_500
/** After this it is said that it takes long. It goes on all the same. */
const LONG_MS = 60_000

function GettingReady({ project, onBack }: { project: string; onBack: () => void }) {
  const { reads } = useCalls()
  const it = useRead("projects.get", { project })
  const [long, setLong] = useState(false)
  useEffect(() => {
    const looks = setInterval(() => reads.look("projects.get", { project }), LOOK_MS)
    const late = setTimeout(() => setLong(true), LONG_MS)
    return () => (clearInterval(looks), clearTimeout(late))
  }, [reads, project])
  return (
    <Shape at="team" title="They get ready" says="The yes is there. The team takes its places, and this goes on by itself." back={{ go: onBack }}>
      <Goes>{long ? "It takes longer than usual. You can leave this window, and nothing is lost." : "The factory gets ready what the team works with."}</Goes>
      {long && it.data?.reason ? (
        <Fold>
          <p>{it.data.reason}</p>
        </Fold>
      ) : null}
    </Shape>
  )
}

/** The rules that a person wants to know before a yes, by their key, with a short name. All the others stand below, and the window for the yes has every one of them. */
const FIRST: Record<string, string> = {
  "autonomy.plan": "What done means",
  "autonomy.change": "Each change",
  "autonomy.merge": "Finished work",
  "budgets.dayUsd": "Money in a day",
  judges: "Who judges",
  "computer.hosts": "Outside addresses",
  "computer.secrets": "Keys for the product",
}

/** "What it may spend in a day: At most $20." as a name and a value. The value is in the words of the factory. */
function factOf(says: readonly string[], short?: string): Fact {
  const [first = "", ...rest] = says
  const cut = first.indexOf(": ")
  const name = cut < 0 ? first.replace(/:$/, "") : first.slice(0, cut)
  const value = [cut < 0 ? "" : first.slice(cut + 2), ...rest.map((line) => line.trim())].filter(Boolean)
  const said = value.join("\n")
  return [short ?? name, said === "none" ? "None" : said]
}

function Rules({ project, of, onBack }: { project: string; of: Output<"approvals.get">; onBack: () => void }) {
  const name = useName()
  const can = useCan("approvals.give")
  const away = useStatus().is === "away"
  const give = useChange("approvals.give")
  const why = useWhy(give.now)
  // The yes of one factory can be for several projects at once. What stands first is about this one.
  const here = (ask: (typeof of.asks)[number]): boolean => !ask.project || ask.project.split("/").at(-1) === project
  const main = Object.keys(FIRST).flatMap((key) => of.asks.filter((ask) => ask.key === key && here(ask)))
  const rest = of.asks.filter((ask) => !main.includes(ask))
  const places = new Set(of.asks.map(({ project: whose }) => whose).filter(Boolean))
  const settled = !of.digest && !of.asks.length && !of.problems.length
  if (settled || give.now.is === "done") return <GettingReady project={project} onBack={onBack} />
  return (
    <Shape
      at="team"
      title="May they begin?"
      says="This is what they may do from now on. Nothing starts before an owner says yes, and you can change each of it later."
      back={{ go: onBack }}
      on={of.digest && (can === "yes" || can === "away") ? { name: "Go on to your yes…", go: () => void give.send({ project, seen: of.digest! }, { says: "your yes" }), busy: give.busy, off: away ? whileAway(name) : undefined } : undefined}
    >
      {of.problems.length ? (
        <section className="start-box" aria-label="What is in the way">
          <h2>What is in the way</h2>
          {of.problems.map(({ what, fix }) => (
            <p key={what}>
              {what} {fix}
            </p>
          ))}
        </section>
      ) : null}
      {main.length ? (
        <section className="start-box" aria-label="What they may do">
          <Facts of={main.map(({ key, says }) => factOf(says, FIRST[key]))} />
        </section>
      ) : null}
      {places.size > 1 ? <p className="start-note">This yes is also for {places.size - 1 === 1 ? "another project" : `${places.size - 1} other projects`} of this factory that {places.size - 1 === 1 ? "waits" : "wait"} for it.</p> : null}
      {rest.length ? (
        <Fold>
          <Facts of={rest.map(({ says }) => factOf(says))} />
        </Fold>
      ) : null}
      {can === "role" ? <p className="start-note">An owner of this factory gives this yes. Until then the project waits, and nothing is lost.</p> : null}
      {why ? <Wrong {...why} /> : null}
    </Shape>
  )
}

