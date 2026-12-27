// The last step: the first wish. The field is the one of the whole app, so what is written here behaves as everywhere: it
// becomes a goal, and the goal opens with what will be true, to agree with.

import { useEffect } from "react"
import { useRead } from "../calls"
import { useFactory } from "../here"
import { Button } from "../ui/Button"
import { WishField } from "../wish/Field"
import { useTarget } from "../wish/target"
import { own, useStore } from "../store"
import { Shape } from "./Shape"

const PLACE = "start"
/** What people often want first of something that customers use. They are words for the field, and nobody is asked for them. */
const EXAMPLES = ["Customers can pay when they order", "The letters on the phone are too small", "I want to see each morning what was sold"]

export function FirstWish({ project, onDone, onLater }: { project: string; onDone: (goal: string | null) => void; onLater: () => void }) {
  const factory = useFactory()
  const { memory } = factory
  const { now, all, choose } = useTarget()
  const words = useStore(memory.drafts, (drafts) => own(drafts, `wish/${PLACE}`) ?? "")
  const id = `${factory.id}/${project}`
  // A wish of before may have gone to another project. Here it is for the new one, until somebody chooses otherwise.
  const known = all.some((each) => each.id === id)
  useEffect(() => {
    if (known) choose(id)
  }, [known, id])

  const goals = useRead("goals.list", { project, limit: 1 })
  const first = goals.data?.items[0]?.id ?? null
  useEffect(() => {
    if (first) onDone(first)
  }, [first])

  return (
    <Shape at="wish" title="What do you want to make better?" says="In your own words, as you would say it to a colleague. The team writes down what it understood, and nothing is built before you agree." aside={<Button onPress={onLater}>Later. Show me the app</Button>}>
      <div className="start-wish" data-ready={now?.id === id || undefined}>
        <WishField place={PLACE} />
      </div>
      <p className="start-quiet">For example</p>
      <div className="start-ideas">
        {EXAMPLES.map((each) => (
          <Button
            key={each}
            pressed={words === each}
            onPress={() => {
              memory.setDraft(`wish/${PLACE}`, each)
              document.querySelector<HTMLTextAreaElement>(".start-wish textarea")?.focus()
            }}
          >
            {each}
          </Button>
        ))}
      </div>
    </Shape>
  )
}
