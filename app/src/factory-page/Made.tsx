// What the factory made for itself because the team missed it again and again, with how much each is used. Every one can be
// taken out again.

import { IconPlus } from "@tabler/icons-react"
import { useState } from "react"
import { After } from "../connect/After"
import { useAll, useDo } from "../connect/use"
import { useAround } from "../settings/around"
import { Lines } from "../settings/Line"
import { say } from "../ui"
import { Reading } from "../goal/Reading"
import { Button, Buttons } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { Area } from "./Area"
import { openSheet } from "./asked"
import { inOrder, markOf, saysOf, titleOf, useOf } from "./wishes"
import { OneSetting } from "./OneSetting"
import { plain, sentences } from "./way"

const HOW = [
  "Somebody misses the same thing three times, in two tasks or more. Or you say that it is missing.",
  "It is made in a sealed copy. It gets no key and no new address.",
  "Another model reads it.",
  "It is tried on work that was done before, without it and with it.",
  "Better: it goes in, and you can take it out here. The same or worse: it is put aside.",
  "Nobody opened it in 50 tasks or 30 days, whichever is later: it goes out by itself.",
]

export function Made() {
  const { project } = useAround()
  const { list } = useAll("wishes.list", {}, project?.id)
  const usage = useAll("wishes.usage", {}, project?.id)
  const rows = usage.list.data?.items ?? []
  const add = useDo("wishes.add", project?.id)
  const [words, setWords] = useState<string | null>(null)
  const act = add.drawn ? (
    <Button icon={IconPlus} off={add.off} onPress={() => setWords("")}>
      Say what is missing
    </Button>
  ) : null
  const form =
    words === null ? null : (
      <div className="how-box">
        <Area name="What does the team need?" value={words} onChange={setWords} placeholder="For example: advice on how we write about plants" first rows={2} />
        <After of={add} />
        <Buttons>
          <Button
            busy={add.busy}
            off={words.trim() ? add.off : "Something has to stand there."}
            onPress={() => void add.send({ what: words.trim() }, { says: "what is missing" }).then((end) => end.is === "done" && (setWords(null), say("It is on the list")))}
          >
            Put it on the list
          </Button>
          <Button kind="bare" onPress={() => setWords(null)}>
            Never mind
          </Button>
        </Buttons>
      </div>
    )
  return (
    <>
      <p className="how-lead">When the team misses the same thing three times, it makes something for itself. It only stays when it proves to help.</p>
      <Reading inside got={list} shape="list" what="What it made for itself" works="The rest of your factory. What is in use stays in use.">
        {({ items }) =>
          items.length ? (
            <>
              <RowList label="Made by itself">
                {inOrder(items).map((wish) => (
                  <Row key={wish.id} lead={<StateMark of={markOf(wish)} />} title={titleOf(wish)} says={saysOf(wish)} onOpen={() => openSheet({ is: "made", id: wish.id })} />
                ))}
              </RowList>
              {form ?? (act ? <Buttons>{act}</Buttons> : null)}
            </>
          ) : (
            (form ?? (
              <Empty title="Nothing yet" act={act}>
                As soon as the team misses the same thing again and again, it stands here, with what was made of it.
              </Empty>
            ))
          )
        }
      </Reading>
      {rows.length ? (
        <Section title="How much it is used">
          <RowList label="How much it is used">
            {rows.map(({ part, by, ...counts }) => (
              <Row key={part} title={plain(part.replace(/^\S+ /, ""))} says={sentences(by === "factory" ? "Made by the factory" : "Added by a person", useOf(counts))} />
            ))}
          </RowList>
        </Section>
      ) : null}
      <Section title="How it goes in">
        <ol className="how-next">
          {HOW.map((each) => (
            <li key={each}>{each}</li>
          ))}
        </ol>
        <p className="how-says">Anything that costs money, needs a key or reaches a new address is asked first.</p>
      </Section>
      <Section title="What it may do alone">
        <Lines label="What it may do alone">
          <OneSetting id="autonomy.extend" />
          <OneSetting id="budgets.extendUsd" />
        </Lines>
      </Section>
    </>
  )
}
