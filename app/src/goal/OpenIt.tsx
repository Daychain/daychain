// How to get at what was finished while the factory cannot keep it running for you: a copy of the project in a folder of
// your own, as `daychain result` makes it, and the one line that starts it.

import type { Id } from "@protocol"
import { useCan } from "../calls"
import { useCanSoon } from "../change/soon"
import { Section } from "../ui/Page"

export function OpenIt({ project }: { project: Id }) {
  const runs = useCanSoon("products.open", project)
  const takes = useCan("projects.result", project)
  if (runs === "yes" || takes !== "yes") return null
  return (
    <Section title="Use it yourself">
      <p className="goal-quiet">The product cannot run inside Daychain yet. You can have a copy on your computer: open a terminal in an empty folder and run the line below. It makes a folder with your project and says how to start it.</p>
      <p>
        <code>daychain result --project {project}</code>
      </p>
    </Section>
  )
}
