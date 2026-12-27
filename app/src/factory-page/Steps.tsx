// The way of every goal. A press on a step shows who does it, with which model, what they may do and what they get.

import { useMemo } from "react"
import { useCan, useRead } from "../calls"
import { useDoingSoon } from "../change/soon"
import { isThere } from "../connect/use"
import { usePick } from "../remember"
import { useAround } from "../settings/around"
import { modelOf } from "../settings/shows"
import { AgentFace, PersonFace } from "../ui/Faces"
import { Button } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Section } from "../ui/Page"
import { goPage } from "../rooms"
import { useFactory } from "../here"
import { tabId } from "../tabs"
import { openSheet } from "./asked"
import { Give } from "./Give"
import { gets, namesOf, useSkills, useStages, useWorkers, type Worker } from "./read"
import { sayNames, STAGES, stageName, STEPS, YOURS, type Step } from "./way"
import { Why } from "./Why"

const NOTHING = {} as const

export function Steps() {
  const stages = useStages()
  const workers = useWorkers()
  const me = useRead("me.get", NOTHING).data?.person
  const owns = useFactory().may("owner")
  const [picked, pick] = usePick("how/step", "make")
  const of = (stage: string): Worker | undefined => workers.find(({ key }) => key === stages.find((each) => each.stage === stage)?.worker)
  // A step that this factory does not have is not drawn.
  const steps = STEPS.filter((step) => step.stages.some((stage) => stages.some((each) => each.stage === stage)))
  const step = steps.find(({ id }) => id === picked) ?? (picked === YOURS.id ? null : (steps[0] ?? null))
  const own = stages.filter(({ stage }) => !Object.hasOwn(STAGES, stage))
  return (
    <>
      <p className="how-lead">Every goal goes this way. Press a step to see who does it and what they may do.</p>
      <div className="how-route" role="group" aria-label="The steps">
        {steps.map((each) => {
          const worker = of(each.stages[0]!)
          return (
            <button key={each.id} type="button" className="how-step" aria-pressed={each === step} onClick={() => pick(each.id)}>
              <AgentFace id={`${worker?.role ?? each.id}-1`} name={worker?.title ?? each.name} state={worker?.state} size="l" quiet />
              <span>{each.name}</span>
            </button>
          )
        })}
        <button type="button" className="how-step" aria-pressed={!step} onClick={() => pick(YOURS.id)}>
          <PersonFace name={owns ? (me?.name ?? "You") : "Owner"} size="l" quiet />
          <span>{owns ? YOURS.name : THEIRS}</span>
        </button>
      </div>
      {step ? <One key={step.id} step={step} workers={workers} of={of} /> : <Yours />}
      {own.length ? (
        <Section title="Steps of your own" says="This factory has them in its files, beside those above.">
          <Facts of={own.map(({ stage, worker }) => [stageName(stage), workers.find(({ key }) => key === worker)?.title ?? worker] as const)} />
        </Section>
      ) : null}
      <Fold>
        <Exactly />
      </Fold>
    </>
  )
}

/** The names of whoever does it, as the way to them. */
function Who({ of }: { of: Worker }) {
  const names = namesOf(of)
  return (
    <>
      <Button kind="link" onPress={() => openSheet({ is: "colleague", key: of.key })}>
        {names.length ? sayNames(names) : of.title}
      </Button>
      {names.length ? <span className="how-quiet">, {of.title.toLowerCase()}</span> : null}
    </>
  )
}

function One({ step, workers, of }: { step: Step; workers: readonly Worker[]; of: (stage: string) => Worker | undefined }) {
  const { told, project } = useAround()
  const skills = useSkills()
  const can = useCan("routing.get", project?.id)
  const routing = useRead("routing.get", isThere(can) && project ? { project: project.id } : null)
  const change = useDoingSoon("settings.set", project?.id)
  const owns = useFactory().may("owner")
  const first = step.stages[0]!
  const worker = of(first)
  const role = worker?.role
  const picks = routing.data?.roles.find((each) => each.role === role || each.role === worker?.key.split("/").at(-1))?.picks ?? []
  const model = modelOf(told.get(`workers/${worker?.key}/model`)?.value)
  const later = picks.slice(1).map(({ pick }) => modelOf(pick)).filter(Boolean)
  const mine = skills.filter((skill) => skill.on && worker && gets(worker, skill))
  const others = step.stages.slice(1).flatMap((stage) => {
    const it = of(stage)
    return it && it.key !== worker?.key && Object.hasOwn(HELP, stage) ? [[HELP[stage]!, it] as const] : []
  })
  // Who comes last is there when it still is stuck. When nobody comes before them, they are there when it is.
  const helps = others.length === 1 && others[0]![0] === HELP.rescue ? [[HELP.take_over!, others[0]![1]] as const] : others
  const facts: Fact[] = [
    ...(worker ? [["Who", <Who key="who" of={worker} />] as const] : []),
    ...(model
      ? [
          [
            "Model",
            <>
              {model}
              {later.length ? `, then ${later.join(", then ")}` : ""}{" "}
              {change.drawn ? (
                <Button kind="link" off={change.off} onPress={() => openSheet({ is: "colleague", key: worker!.key })}>
                  Change<span className="sr-only"> the model</span>
                </Button>
              ) : null}
            </>,
          ] as const,
        ]
      : []),
    ...helps.map(([when, it]) => [when, <Who key={it.key} of={it} />] as const),
    ["May", step.may],
    ["Gets", step.gets],
    ...(mine.length
      ? [
          [
            "Can look up",
            <span key="skills" className="how-links">
              {mine.map(({ key, title }) => (
                <Button key={key} kind="link" onPress={() => openSheet({ is: "skill", key })}>
                  {title}
                </Button>
              ))}
            </span>,
          ] as const,
        ]
      : []),
    ...asked(step.asks ?? [], told, owns),
  ]
  return (
    <section className="how-box" aria-label={step.name}>
      <h2>{step.name}</h2>
      <p>{step.says}</p>
      <Facts of={facts} />
      {worker ? <Give key={first} stage={first} now={worker} workers={workers} /> : null}
      <Why
        because={step.why}
        about={`(${first})`}
        of={[
          ["Who does it", `blueprint/${first}/worker`],
          ...(worker ? ([["With which model", `workers/${worker.key}/model`]] as const) : []),
          ...(step.asks ?? []).map(([key]) => ["Whether you are asked", key] as const),
        ]}
      />
    </section>
  )
}
/** When somebody else comes in. */
const HELP: Record<string, string> = { plan: "Cuts it into tasks", take_over: "When it is stuck", rescue: "When it still is" }

/** What it is called for everybody who is no owner. */
const THEIRS = "Owner’s yes"
/** Whether a person is asked at this step, as it is set now. */
function asked(all: readonly (readonly [string, string])[], told: ReturnType<typeof useAround>["told"], owns: boolean): Fact[] {
  return all.flatMap(([key, what]) => {
    const value = told.get(key)?.value
    if (value !== "ask" && value !== "auto") return []
    return [[owns ? YOURS.name : THEIRS, `${value === "auto" ? "It goes on without asking" : owns ? "You are asked" : "An owner is asked"}. ${what}`] as const]
  })
}

/** What only a person decides. */
function Yours() {
  const { told } = useAround()
  const factory = useFactory()
  const owns = factory.may("owner"), name = owns ? YOURS.name : THEIRS
  const set = YOURS.asks.flatMap(([key, what]) => {
    // Going live is fixed in Daychain itself, so no file has to say it.
    const value = key === "autonomy.publish" ? "ask" : told.get(key)?.value
    return value === "ask" || value === "auto" ? [{ what, asks: value === "ask" }] : []
  })
  const list = (asks: boolean) => set.filter((each) => each.asks === asks).map(({ what }) => what)
  const both: Fact[] = [
    ["Who", owns ? "You, and whoever you make an owner" : "The owners of this factory"],
    ...(list(true).length ? [[owns ? "You are asked" : "They are asked", <Lines key="ask" of={list(true)} />] as const] : []),
    ...(list(false).length ? [[owns ? "Goes on without you" : "Goes on without them", <Lines key="auto" of={list(false)} />] as const] : []),
    ["Never asked", "How something is built. That is for the team to decide"],
  ]
  return (
    <section className="how-box" aria-label={name}>
      <h2>{name}</h2>
      <p>{YOURS.says}</p>
      <Facts of={both} />
      {owns ? (
        <div className="how-under">
          <Button onPress={() => goPage(factory, tabId("setting", "protection"))}>Change when you are asked</Button>
        </div>
      ) : null}
      <Why because={YOURS.why} of={YOURS.asks.slice(1).map(([key, what]) => [what, key] as const)} />
    </section>
  )
}
const Lines = ({ of }: { of: readonly string[] }) => (
  <ul>
    {of.map((each) => (
      <li key={each}>{each}</li>
    ))}
  </ul>
)

/** Every stage as the files have it: what goes in, what comes out, who does it, and where that stands. */
function Exactly() {
  const stages = useStages()
  const workers = useWorkers()
  const { told } = useAround()
  const rows = useMemo(
    () =>
      stages.map(({ stage, worker }) => {
        const it = workers.find(({ key }) => key === worker)
        const itself = STAGES[stage]?.role === null
        const place = told.get(`blueprint/${stage}/worker`)?.where
        const model = modelOf(told.get(`workers/${worker}/model`)?.value)
        const runner = told.get(`workers/${worker}/runner`)?.value
        return { stage, known: STAGES[stage], by: itself ? "The factory itself. No model is asked, and none can say that it went well" : [it?.key ?? worker, model, typeof runner === "string" ? `computer “${runner}”` : ""].filter(Boolean).join(", "), place }
      }),
    [stages, workers, told],
  )
  return (
    <ol className="how-stages">
      {rows.map(({ stage, known, by, place }) => (
        <li key={stage}>
          <h3>
            {stageName(stage)} <code>{stage}</code>
          </h3>
          <Facts
            of={[
              ["By", by],
              ...(known ? ([["Gets", known.gets], ["Gives", known.gives], ["Then", known.then]] as const) : []),
              ...(place ? [["Set in", <span key="at" className="mono">{place.replace(/:(\d+)$/, ", line $1")}</span>] as const] : []),
            ]}
          />
        </li>
      ))}
    </ol>
  )
}
