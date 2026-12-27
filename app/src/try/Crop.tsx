import type { Id } from "@protocol"
import { useShot } from "../goal/shots"
import type { Seen } from "../goal/words"
import type { Place } from "./place"

/** The part of a picture that somebody pointed at, with the place in its middle. Nothing when the picture is not here. */
export function Crop({ project, place }: { project: Id; place: Extract<Place, { on: "picture" }> }) {
  const { shot } = useShot(project, { run: place.run, id: place.picture, sha256: place.sha256 } as Seen)
  if (!shot) return null
  return (
    <span className="try-crop" data-shape={shot.shape} role="img" aria-label="The place that you pointed at">
      <img src={shot.url} alt="" draggable={false} style={{ transform: `translate(${-place.x * 100}%, ${-place.y * 100}%)` }} />
      <i />
    </span>
  )
}
