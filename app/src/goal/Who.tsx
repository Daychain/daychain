import type { ReactNode } from "react"
import type { State } from "../states"
import { AgentFace, PersonFace, type FaceSize } from "../ui/Faces"
import { When } from "../ui/When"

/** Somebody as the record names them. */
export type Actor = { kind: string; id: string; name: string }

/** The face of whoever it was: a circle with a letter for a person, a shape for a colleague, a dashed one for a guest. */
export function Face({ who, size = "s", state }: { who: Actor; size?: FaceSize; /** What a colleague does now, for its eyes. */ state?: State }) {
  if (who.kind === "person") return <PersonFace name={who.name} size={size} quiet />
  return <AgentFace id={who.id} name={who.name} size={size} state={state} guest={who.kind === "program"} quiet />
}

/** Who and when, below something that was seen or made: "Hal, 09:40. Tried in a browser". */
export function By({ who, at, joins = ".", children }: { who: Actor | null; at: number | null; joins?: "." | ","; children?: ReactNode }) {
  return (
    <span className="goal-by">
      {who ? <Face who={who} /> : null}
      <span>
        {who ? (
          <>
            {who.name}
            {at === null ? null : ", "}
          </>
        ) : null}
        {at === null ? null : <When at={at} withTime />}
        {children && (who || at !== null) ? <>{joins} </> : null}
        {children}
      </span>
    </span>
  )
}
