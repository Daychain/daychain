// Changing what an outside agent may do. Less counts at once. For more the factory asks for a yes, and says itself what is more.

import { IconSearch } from "@tabler/icons-react"
import { useEffect, useState, type ReactNode } from "react"
import { useName } from "../ask/name"
import { offWhileAway, useCan, useChange, useRead } from "../calls"
import { useNow } from "../format"
import { useWhy, Wrong } from "../start/Shape"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices, Segments, Switch } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Row, RowList } from "../ui/Row"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { DAY, dayName, extrasOf, isMore, MUCH, muchOf, sayDay, type Grant, type Hours, type Much, type Program } from "./allowed"

const LONG = [
  { id: "as", name: "As it is" },
  { id: "7", name: "A week" },
  { id: "30", name: "A month" },
  { id: "90", name: "Three months" },
  { id: "365", name: "A year" },
] as const
const WORKING: Hours = { from: "09:00", to: "18:00", days: [1, 2, 3, 4, 5] }
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function GrantWindow({ program, open, onClose }: { program: Program; open: boolean; onClose: () => void }) {
  // Begun anew each time, from what holds then.
  return open ? <Form program={program} onClose={onClose} /> : null
}

type Typed = { day: string; goal: string; goals: string }
const typedOf = ({ limits }: Grant): Typed => ({ day: String(limits.usdPerDay ?? ""), goal: String(limits.usdPerGoal ?? ""), goals: String(limits.goalsPerDay ?? "") })
/** Null: no limit. Undefined: that is no number. */
const numberOf = (typed: string, whole = false): number | null | undefined => {
  const plain = typed.trim().replace(",", ".")
  if (!plain) return null
  const value = Number(plain)
  return Number.isFinite(value) && value >= 0 && (!whole || Number.isInteger(value)) ? value : undefined
}

function Form({ program, onClose }: { program: Program; onClose: () => void }) {
  const now = useNow()
  const name = useName()
  const { grant: had } = program
  const [grant, setGrant] = useState<Grant>(had)
  const [typed, setTyped] = useState<Typed>(() => typedOf(had))
  const [long, setLong] = useState<(typeof LONG)[number]["id"]>("as")
  const projects = useRead("factory.status", {}).data?.projects ?? []
  const can = useCan("programs.change")
  const change = useChange("programs.change")
  const why = useWhy(change.now)
  const patch = (next: Partial<Grant>): void => setGrant((now) => ({ ...now, ...next }))
  const [day, goal, goals] = [numberOf(typed.day), numberOf(typed.goal), numberOf(typed.goals, true)]
  const { hours } = grant.limits
  const badHours = hours !== null && (!TIME.test(hours.from) || !TIME.test(hours.to) || !hours.days.length)
  const bad = day === undefined || goal === undefined || goals === undefined || badHours || grant.projects?.length === 0
  const next: Grant = { ...grant, limits: { ...grant.limits, usdPerDay: day ?? null, usdPerGoal: goal ?? null, goalsPerDay: goals ?? null }, ends: long === "as" ? had.ends : Date.now() + Number(long) * DAY }
  const more = !bad && isMore(had, next)

  const much = (id: Much): void => {
    // Looking is what a viewer does, and for everything else it has to be a member at least.
    const role = id === "look" ? "viewer" : grant.role === "viewer" ? "member" : grant.role
    patch({ may: [id, ...extrasOf(grant)], role })
  }
  const keep = async (): Promise<void> => {
    const end = await change.send({ program: program.id, grant: next }, { says: "what it may do" })
    if (end.is !== "done") return
    say("It counts from now on")
    onClose()
  }
  const setHours = (to: Hours | null): void => patch({ limits: { ...grant.limits, hours: to } })
  return (
    <Window
      open
      onClose={onClose}
      title={`What ${program.name} may do`}
      foot={
        <Buttons>
          <Button kind="main" busy={change.busy} off={bad ? "Something above is not right yet." : can === "away" ? offWhileAway(name) : undefined} onPress={() => void keep()}>
            {more ? "Allow it this…" : "Keep it like this"}
          </Button>
          <Button onPress={onClose}>{SAY.neverMind}</Button>
        </Buttons>
      }
    >
      <p className="people-lead">Less counts at once. For more, the factory asks for your yes. It can never do more than {program.for.name} may do.</p>
      <Choices label="How much it may do" value={grant.role === "viewer" ? "look" : muchOf(grant)} onChoose={(id) => much(id as Much)} of={MUCH.map(({ id, title, says, never }) => ({ id, title, says: `${says} ${never}` }))} />
      <Extras program={program} may={grant.may} onTake={(call) => patch({ may: grant.may.filter((each) => each !== call) })} onGiven={(call) => setGrant((now) => ({ ...now, may: [...now.may.filter((each) => each !== call), call] }))} />

      <h3>Where</h3>
      <Line says="Every project, also later ones">
        <Switch label="Every project, also later ones" on={grant.projects === null} onTurn={(on) => patch({ projects: on ? null : projects.map(({ id }) => id) })} />
      </Line>
      {grant.projects ? (
        <RowList label="In which projects">
          {projects.map((project) => (
            <Row
              key={project.id}
              title={project.name}
              act={<Switch label={project.name} on={grant.projects!.includes(project.id)} onTurn={(on) => patch({ projects: on ? [...grant.projects!, project.id] : grant.projects!.filter((id) => id !== project.id) })} />}
            />
          ))}
        </RowList>
      ) : null}
      {grant.projects?.length === 0 ? <p className="field-wrong">Choose one project at least, or shut it out.</p> : null}

      <h3>Limits</h3>
      <div className="people-fields">
        <Field label="Dollars a day" value={typed.day} onChange={(to) => setTyped({ ...typed, day: to })} example="No limit" wrong={day === undefined ? "Write a number, for example 10." : undefined} />
        <Field label="Dollars for a goal" value={typed.goal} onChange={(to) => setTyped({ ...typed, goal: to })} example="No limit" wrong={goal === undefined ? "Write a number, for example 5." : undefined} />
        <Field label="Goals a day" value={typed.goals} onChange={(to) => setTyped({ ...typed, goals: to })} example="No limit" wrong={goals === undefined ? "Write a whole number." : undefined} />
      </div>
      <p className="people-says">An empty field is no limit of its own. The limits of the factory hold all the same.</p>
      <Line says="Change things only at certain hours">
        <Switch label="Change things only at certain hours" on={hours !== null} onTurn={(on) => setHours(on ? (had.limits.hours ?? WORKING) : null)} />
      </Line>
      {hours ? (
        <>
          <div className="people-days" role="group" aria-label="On which days">
            {[1, 2, 3, 4, 5, 6, 7].map((each) => (
              <Button key={each} pressed={hours.days.includes(each)} onPress={() => setHours({ ...hours, days: hours.days.includes(each) ? hours.days.filter((other) => other !== each) : [...hours.days, each].sort((a, b) => a - b) })}>
                {dayName(each).slice(0, 3)}
              </Button>
            ))}
          </div>
          <div className="people-fields">
            <Field label="From" value={hours.from} onChange={(from) => setHours({ ...hours, from })} example="09:00" wrong={TIME.test(hours.from) ? undefined : "For example 09:00."} />
            <Field label="To" value={hours.to} onChange={(to) => setHours({ ...hours, to })} example="18:00" wrong={TIME.test(hours.to) ? undefined : "For example 18:00."} />
          </div>
          {hours.days.length ? null : <p className="field-wrong">Choose one day at least.</p>}
        </>
      ) : null}

      <h3>Until when</h3>
      <Segments label="Until when it may come in" of={LONG} value={long} onChoose={setLong} />
      <p className="people-says">It ends by itself on {sayDay(next.ends, now)}.</p>
      {why ? <Wrong what={`It may do what it could before. ${why.what}`} now={why.now} /> : null}
    </Window>
  )
}

/** A switch or a choice at the end of its sentence. */
const Line = ({ says, children }: { says: string; children: ReactNode }) => (
  <div className="people-line">
    <span>{says}</span>
    {children}
  </div>
)

/** Single things beside that, each of which was allowed by itself. */
function Extras({ program, may, onTake, onGiven }: { program: Program; may: readonly string[]; onTake: (call: string) => void; onGiven: (call: string) => void }) {
  const [open, setOpen] = useState(false)
  const [find, setFind] = useState("")
  const [words, setWords] = useState("")
  const can = useCan("programs.give")
  const give = useChange("programs.give")
  const why = useWhy(give.now)
  useEffect(() => {
    const timer = setTimeout(() => setWords(find.trim()), 250)
    return () => clearTimeout(timer)
  }, [find])
  const found = useRead("operations.find", open && words.length > 1 ? { find: words, effect: "changes", limit: 20 } : null)
  const extras = extrasOf({ may: [...may] })
  // Only what this factory can do. What is never done for a program it refuses, and then the reason stands below.
  const items = (found.data?.items ?? []).filter(({ name, now }) => now && !program.grant.may.includes(name)).slice(0, 8)
  if (!extras.length && can !== "yes") return null
  return (
    <>
      {extras.length ? (
        <RowList label="Allowed one by one">
          {extras.map((name) => (
            <Extra key={name} name={name} act={<Button onPress={() => onTake(name)}>Take it away</Button>} />
          ))}
        </RowList>
      ) : null}
      {can !== "yes" ? null : open ? (
        <div className="people-pick">
          <Field label="What else may it do?" value={find} onChange={setFind} icon={IconSearch} type="search" example="Set a limit" says="Each one is allowed by itself, after your yes." first />
          {items.length ? (
            <RowList label="What was found">
              {items.map(({ name, does }) => (
                <Row key={name} title={does.replace(/\.$/, "")} act={<Button busy={give.busy} onPress={() => void give.send({ program: program.id, call: name }, { says: "allowing it this" }).then((end) => void (end.is === "done" && (setFind(""), onGiven(name), say("It may do that too"))))}>Allow it</Button>} />
              ))}
            </RowList>
          ) : words.length > 1 && found.is === "there" ? (
            <p className="people-says">Nothing else fits that.</p>
          ) : words.length > 1 && found.is === "failed" ? (
            <Wrong what="What it could do could not be read." now="What it may do stays as it was." />
          ) : null}
          {why ? <Wrong what={why.what} now={why.now} /> : null}
        </div>
      ) : (
        <Buttons>
          <Button onPress={() => setOpen(true)}>Allow one more thing…</Button>
        </Buttons>
      )}
    </>
  )
}

function Extra({ name, act }: { name: string; act: ReactNode }) {
  return <Row title={useRead("operations.get", { name }).data?.does.replace(/\.$/, "") ?? "One more thing"} act={act} />
}
