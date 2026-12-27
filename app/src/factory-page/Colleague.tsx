// One colleague, from the right: who they are, what they are told, how they are called and how each of them sounds, with
// which models they work, and what they can look up.

import { useDoingSoon } from "../change/soon"
import { useCan, useRead } from "../calls"
import { isThere } from "../connect/use"
import { Side } from "../connect/Side"
import { After } from "../connect/After"
import { useDo } from "../connect/use"
import { useOpen } from "../place"
import { useAround } from "../settings/around"
import { Lines } from "../settings/Line"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { AgentFace } from "../ui/Faces"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Section } from "../ui/Page"
import { StateMark } from "../ui/StateMark"
import { closeSheet, openSheet } from "./asked"
import { Differs } from "./Differs"
import { Names } from "./Names"
import { Told } from "./Told"
import { gets, useSkills, useWorkers, type Worker } from "./read"
import { OneSetting } from "./OneSetting"
import { useShape } from "./shape"
import { plain, sayAll, stageName } from "./way"
import { Why } from "./Why"

export function Colleague({ of }: { of: string }) {
  const all = useWorkers()
  const worker = all.find(({ key }) => key === of)
  const others = all.flatMap((each) => (each === worker ? [] : each.names))
  return (
    <Side open onClose={closeSheet} title={worker?.title ?? plain(of)} foot={worker ? <Foot of={worker} /> : undefined}>
      {worker ? <Whole of={worker} others={others} /> : <p>There is nobody with this name in the factory any more.</p>}
    </Side>
  )
}

function Whole({ of, others }: { of: Worker; others: readonly string[] }) {
  const { project } = useAround()
  const open = useOpen()
  const skills = useSkills().filter((skill) => skill.on && gets(of, skill))
  const kind = kindOf(of)
  const facts: Fact[] = [
    ["Does", of.stages.length ? sayAll(of.stages.map(stageName)) : "No step now. Give it one under Steps"],
    ...(of.seats.length
      ? [
          [
            "In the team now",
            <span key="seats" className="how-links">
              {of.seats.map((seat) => (
                <Button key={seat.id} kind="link" onPress={() => (closeSheet(), open(`colleague:${seat.id}`, project ? { ws: project.id } : {}))}>
                  {seat.name}
                </Button>
              ))}
            </span>,
          ] as const,
        ]
      : []),
    ...(skills.length
      ? [
          [
            "Can look up",
            <span key="skills" className="how-links">
              {skills.map(({ key, title }) => (
                <Button key={key} kind="link" onPress={() => openSheet({ is: "skill", key })}>
                  {title}
                </Button>
              ))}
            </span>,
          ] as const,
        ]
      : []),
  ]
  return (
    <div className="how-one">
      <div className="how-who" data-first tabIndex={-1}>
        <AgentFace id={`${of.role}-1`} name={of.title} state={of.state} size="l" quiet />
        <p>{of.does || "Nobody has said what it is for."}</p>
      </div>
      <Facts of={facts} />
      <Told of={of} />
      <Names of={of} team={others} />
      <Section title="With which models, and where">
        <Lines label="With which models, and where">
          <OneSetting id={`workers/${of.key}/model`} title="Model" />
          <OneSetting id={`workers/${of.key}/ladder`} title="Stronger ones, for what is hard" />
          <OneSetting id={`workers/${of.key}/runner`} title="Computer" />
        </Lines>
      </Section>
      <Why
        about={`(${kind})`}
        of={[
          ["What it is told", `workers/${of.key}/instructions`],
          ["What they are called", `workers/${of.key}/names`],
          ["With which model", `workers/${of.key}/model`],
          ...of.stages.map((stage) => [`Does “${stageName(stage)}”`, `blueprint/${stage}/worker`] as const),
        ]}
      />
      <File of={of} />
    </div>
  )
}
const kindOf = ({ key }: Pick<Worker, "key">): string => key.split("/").at(-1)!

function File({ of }: { of: Worker }) {
  const { project } = useAround()
  const can = useCan("parts.get", project?.id)
  const got = useRead("parts.get", isThere(can) && project ? { project: project.id, kind: "worker", name: of.key } : null)
  const part = got.data
  return (
    <Fold>
      <Facts of={[["Its name in the files", <code key="name">{of.key}</code>], ...(part?.file ? [["Its file", <span key="file" className="mono">{part.file}</span>] as const] : []), ...(part ? [["Its version", <code key="version">{part.version.replace(/^sha256:/, "").slice(0, 12)}</code>] as const] : [])]} />
      {part?.problems.length ? (
        <ul className="how-list">
          {part.problems.map((each) => (
            <li key={each}>{each}</li>
          ))}
        </ul>
      ) : null}
    </Fold>
  )
}

/** Trying it on a small task, and taking away one that was made here. */
function Foot({ of }: { of: Worker }) {
  const { project, told } = useAround()
  const test = useDo("parts.test", project?.id)
  const mayTest = useDoingSoon("parts.test", project?.id)
  const remove = useShape("parts.remove")
  const from = told.get(`workers/${of.key}/instructions`)?.from
  const own = !of.key.startsWith("@") && (from === "factory" || from === "project")
  const input = { ...(project ? { project: project.id } : {}), kind: "worker" as const, name: of.key }
  if (!mayTest.drawn && !(own && remove.drawn)) return null
  return (
    <div className="how-foot">
      {test.now.is === "works" ? (
        <p className="how-looks" role="status">
          <StateMark of="working" quiet />
          <span>{test.now.job.says || "It does a small task. That takes some minutes."}</span>
        </p>
      ) : null}
      {test.now.is === "done" ? <p role="status">{cameOf(test.now.data)}</p> : null}
      <After of={test} still="It could not be tried." />
      <Differs of={remove} yes="Take it away" says="taking a colleague away" onNever={remove.drop} onDone={() => (say(`${of.title} is taken away`), closeSheet())} />
      {remove.is === "shown" ? null : (
        <Buttons
          aside={
            own && remove.drawn ? (
              <Button kind="bare" busy={remove.is === "looking"} off={of.stages.length ? `It still does “${stageName(of.stages[0]!)}”. Give that to somebody else first.` : remove.off} onPress={() => void remove.look(input)}>
                Take it away…
              </Button>
            ) : undefined
          }
        >
          {mayTest.drawn ? (
            <Button busy={test.busy} off={mayTest.off} onPress={() => void test.send(input, { says: "trying a colleague out" })}>
              Give it a small task
            </Button>
          ) : null}
        </Buttons>
      )}
    </div>
  )
}
/** What came of a trial, in the words of the factory when it has some. */
export function cameOf(result: unknown): string {
  const { ok, says } = (typeof result === "object" && result !== null ? result : {}) as { ok?: unknown; says?: unknown }
  if (typeof says === "string" && says) return says
  return ok === false ? "It did not manage the small task." : "It is through with the small task."
}
