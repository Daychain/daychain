// What became of the reports about Daychain itself. They go to one project, the one where Daychain is worked on, and the line
// is only there when this person said something about it.

import { useRead } from "../calls"
import type { Places } from "../goals"
import { Button } from "../ui/Button"
import { StateMark } from "../ui/StateMark"
import { howMany } from "../words"
import { useImprovements } from "./read"

/** `here`: the project that shows. On its own list the line would only say the same again. */
export function Itself({ places, here, onLook }: { places: Places; here: string; onLook: (project: string) => void }) {
  return places.filter(({ project }) => project.id !== here).map(({ project }) => <Line key={project.id} project={project.id} onLook={onLook} />)
}

function Line({ project, onLook }: { project: string; onLook: (project: string) => void }) {
  const itself = useRead("improvements.settings", { project }).data?.daychain === true
  const mine = useImprovements(itself ? project : null, { mine: true })
  const all = mine.data?.items ?? []
  if (!all.length || mine.data?.more) return null
  const fixed = all.filter(({ state }) => state === "watching" || state === "better").length
  return (
    <div className="improve-line">
      <StateMark of={fixed === all.length ? "done" : "in_review"} quiet />
      <p>
        <b>Daychain itself:</b> {fixed ? `${fixed} of your ${all.length} ${all.length === 1 ? "report" : "reports"} ${fixed === 1 ? "is" : "are"} fixed.` : `you reported ${howMany(all.length, "improvement")}. None is fixed yet.`}
      </p>
      <Button kind="link" onPress={() => onLook(project)}>
        Look
      </Button>
    </div>
  )
}
