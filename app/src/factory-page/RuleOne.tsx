// One rule: who said it and when, what it said before, saying it differently, and taking it away. What was taken away stays
// readable, and an earlier version is brought back by saying it again.

import { useState } from "react"
import { useRead } from "../calls"
import { After } from "../connect/After"
import { Side } from "../connect/Side"
import { useDo } from "../connect/use"
import { NotRead } from "../goal/Reading"
import { useAround } from "../settings/around"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { When } from "../ui/When"
import { Area } from "./Area"
import { closeSheet, openSheet } from "./asked"
import { HEARS, isWide, lengthOf, noteOf, ruleOf, type Note } from "./notes"

export function RuleOne({ of }: { of: string }) {
  const { project, me } = useAround()
  const got = useRead("memory.get", project ? { project: project.id, memory: of } : null)
  const note = got.data?.note
  // A version in which only its state was another one says nothing new here.
  const before = got.data ? got.data.earlier.filter((each) => ruleOf(each) !== ruleOf(got.data!.note)) : []
  const [words, setWords] = useState<string | null>(null)
  const write = useDo("memory.write", project?.id)
  const retire = useDo("memory.retire", project?.id)
  if (!project) return null
  // What a person said, only a person takes back: the factory asks for a proof of it each time.
  const asks = write.now.is === "asks" || retire.now.is === "asks"
  const holds = note?.status === "current" || note?.status === "disputed"
  /** As long as this one holds, the new one takes its place. One that no longer holds is said anew. */
  const again = async (said: string, scope: string[]): Promise<void> => {
    const end = await write.send({ project: project.id, kind: "decision", ...noteOf(said), scope, evidence: [], ...(holds ? { replaces: of } : {}) }, { says: "your rule" })
    if (end.is !== "done") return
    say("It holds like this from the next task on")
    openSheet({ is: "rule", id: end.data.id })
  }
  const foot =
    note && (write.drawn || (holds && retire.drawn)) ? (
      <div className="how-foot">
        <After of={write} still="Nothing was changed." />
        <After of={retire} still="The rule still holds." />
        {asks ? null : !holds ? (
          <Buttons>
            <Button busy={write.busy} off={write.off} onPress={() => void again(ruleOf(note), note.scope)}>
              Let it hold again
            </Button>
          </Buttons>
        ) : words === null ? (
          <Buttons
            aside={
              retire.drawn ? (
                <Button kind="bare" busy={retire.busy} off={retire.off} onPress={() => void retire.send({ project: project.id, memory: of }, { says: "taking a rule away" }).then((end) => end.is === "done" && (say("The rule is taken away. It no longer holds from the next task on"), closeSheet()))}>
                  Take it away…
                </Button>
              ) : undefined
            }
          >
            {write.drawn ? (
              <Button off={write.off} onPress={() => setWords(ruleOf(note))}>
                Say it differently…
              </Button>
            ) : null}
          </Buttons>
        ) : (
          <Buttons>
            <Button kind="main" busy={write.busy} off={!words.trim() ? "Something has to stand there." : words.trim() === ruleOf(note) ? "Nothing is different yet." : write.off} onPress={() => void again(words, note.scope)}>
              Use it…
            </Button>
            <Button kind="bare" onPress={() => setWords(null)}>
              Never mind
            </Button>
          </Buttons>
        )}
      </div>
    ) : undefined
  return (
    <Side open onClose={closeSheet} title="A rule" foot={foot}>
      {got.is === "loading" ? <Loading shape="talk" what="The rule" /> : got.is === "failed" ? <NotRead why={got.why} what="The rule" works="It holds all the same." inside /> : null}
      {note ? (
        <div className="how-one">
          {words === null ? <p className="how-rule">{ruleOf(note)}</p> : <Area name="The rule" value={words} onChange={setWords} first rows={2} says={lengthOf(words)} />}
          <Facts of={factsOf(note, note.by.id && note.by.id === me ? "You" : note.by.name)} />
          {before.length ? (
            <Section title="What it said before">
              <RowList label="Earlier versions of this rule">
                {before.map((each) => (
                  <Row
                    key={`${each.id}-${each.version}`}
                    title={ruleOf(each)}
                    says={
                      <>
                        {each.by.name}, <When at={each.at} />
                      </>
                    }
                    act={
                      write.drawn && holds && !asks ? (
                        <Button kind="bare" off={write.busy ? "One moment." : write.off} onPress={() => void again(ruleOf(each), each.scope)}>
                          Take this one again…
                        </Button>
                      ) : undefined
                    }
                  />
                ))}
              </RowList>
            </Section>
          ) : null}
          <Fold>
            <Facts
              of={[
                ["Its name in the memory", <code key="id">{note.id}</code>],
                ["Holds for", <span key="scope" className="mono">{note.scope.join(", ") || "Work about the same thing"}</span>],
                ...(note.evidence.length ? [["Where it is from", note.evidence.join(", ")] as const] : []),
              ]}
            />
          </Fold>
        </div>
      ) : null}
    </Side>
  )
}

function factsOf(note: Note, by: string): Fact[] {
  return [
    [
      "Said by",
      <span key="by">
        {by}, <When at={note.at} />
      </span>,
    ],
    ["Holds", { current: isWide(note) ? "For all work" : `Only for ${note.scope.join(", ") || "work about the same thing"}`, disputed: "For now. Somebody says that it is wrong", retired: "No more. It was taken away", superseded: "No more. Another one took its place", draft: "Not yet" }[note.status]],
    ...(note.objection ? [["Against it", note.objection] as const] : []),
    ...(note.status === "current" || note.status === "disputed" ? [["Who hears it", HEARS] as const] : []),
  ]
}
