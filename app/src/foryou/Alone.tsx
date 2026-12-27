// What the team settled by itself: who, what, and why. It never waited for anybody, and it can be said that it should be different.

import { FactoryContext } from "../here"
import { Face } from "../goal/Who"
import { useCanSay } from "../goal/use"
import { Button } from "../ui/Button"
import { openGoal, sayThere } from "../wish/open"
import { readBackTo, useLists } from "./lists"
import { askAll, PART, sourcesOf, useWork } from "./read"
import { Timeline, type Line, type PartProps } from "./Timeline"
import { byPerson, goalNamedIn, joined, lineOf } from "./words"

export function Alone({ spots, sources, find }: PartProps) {
  const work = useWork(spots)
  const decided = useLists("decisions.list", askAll(spots, { limit: PART }))
  const lines = spots.flatMap(({ factory, project, place }, i): Line[] => {
    const { goalOf, say, agents } = work[i]!
    return (decided.lists[i]?.data?.items ?? [])
      .filter((each) => !byPerson(each))
      .map((each): Line => {
        const title = lineOf(say(each.summary), 300)
        const goal = goalOf(each.task ? { kind: "task", id: each.task } : goalNamedIn(`${each.summary}\n${each.why}`))
        const agent = agents.find(({ id }) => id === each.by.id)
        const name = agent?.name ?? each.by.name
        const says = joined(lineOf(say(each.why), 600), name, place)
        return {
          key: `${factory.id}/${project.id}/${each.id}`,
          at: each.at,
          lead: <Face who={{ ...each.by, name }} size="m" state={agent?.state} />,
          title,
          says,
          text: says,
          onOpen: goal ? () => openGoal(factory, project.id, goal.id) : undefined,
          act: goal ? (
            <FactoryContext value={factory}>
              <Different project={project.id} onPress={() => sayThere(factory, project.id, goal.id, `About “${title}”: `)} />
            </FactoryContext>
          ) : undefined,
        }
      })
  })
  return (
    <>
      <p className="foryou-note foryou-first">The team decided these by itself, because they touch no promise, no money, no law, no data and no protection.</p>
      <Timeline
        label="What was decided without you"
        lines={lines}
        sources={[...sources, ...sourcesOf(spots, decided.lists)]}
        back={readBackTo(decided.lists, ({ at }) => at)}
        more={decided.lists.some(({ data }) => data?.more)}
        onMore={decided.more}
        find={find}
        empty={{ title: "The team has decided nothing by itself yet", says: "When it does, you read here who it was, what was decided and why." }}
        cannot="This factory does not tell what was decided."
      />
    </>
  )
}

/** Leads to the talk of the goal with the first words written. Nothing is sent by it. */
function Different({ project, onPress }: { project: string; onPress: () => void }) {
  if (!useCanSay(project)) return null
  return (
    <Button kind="bare" onPress={onPress} tip="Opens the talk of its goal, where you say what should be different">
      Make it different
    </Button>
  )
}
