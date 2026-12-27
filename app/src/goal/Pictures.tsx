import { IconChevronLeft, IconChevronRight, IconPhotoOff, IconX } from "@tabler/icons-react"
import type { KeyboardEvent, ReactNode } from "react"
import type { Id } from "@protocol"
import { IconButton } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { Picture } from "../ui/Picture"
import { Sheet } from "../ui/Sheet"
import { SAY } from "../words"
import { useShot } from "./shots"
import type { Seen } from "./words"

type ShotProps = { project: Id; seen: Seen; alt: string; says?: ReactNode; onOpen?: () => void }

/** One picture that proves something, from the factory, through its service. Its frame is there before it, and when it cannot be had. */
export function Shot({ project, seen, alt, says, onOpen }: ShotProps) {
  const { shot, bad } = useShot(project, seen)
  if (shot) return <Picture src={shot.url} alt={alt} shape={shot.shape} says={says} onOpen={onOpen} />
  return (
    <figure className="picture picture-window" aria-busy={!bad}>
      <div className="picture-frame" role="img" aria-label={bad ? `${alt}. The picture is not here now.` : alt}>
        {bad ? (
          <span className="picture-none">
            <Icon of={IconPhotoOff} />
            <span>The picture is not here now</span>
          </span>
        ) : null}
      </div>
      {says ? <figcaption>{says}</figcaption> : null}
    </figure>
  )
}

export type Shown = { seen: Seen; title: string; says?: ReactNode }

/** The pictures of a goal at their full size, one after the other. */
export function Large({ project, of, at, onTurn, onClose }: { project: Id; of: readonly Shown[]; at: number | null; onTurn: (at: number) => void; onClose: () => void }) {
  const shown = at === null ? undefined : of[at]
  const turn = (by: number) => onTurn((at! + by + of.length) % of.length)
  const keys = (event: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!by || of.length < 2) return
    event.preventDefault()
    turn(by)
  }
  return (
    <Sheet open={!!shown} onClose={onClose} side="center" label={shown?.title ?? ""} className="goal-large">
      {shown ? (
        <div className="goal-large-inside" onKeyDown={keys}>
          <header className="goal-large-head">
            <h2>{shown.title}</h2>
            {of.length > 1 ? (
              <>
                <span className="goal-large-count">
                  {at! + 1} of {of.length}
                </span>
                <IconButton icon={IconChevronLeft} label="The picture before" onPress={() => turn(-1)} />
                <IconButton icon={IconChevronRight} label="The next picture" onPress={() => turn(1)} />
              </>
            ) : null}
            <span data-closes="">
              <IconButton icon={IconX} label={SAY.close} onPress={onClose} />
            </span>
          </header>
          <div className="goal-large-picture">
            <Shot key={shown.seen.id} project={project} seen={shown.seen} alt={shown.title} />
          </div>
          {shown.says ? <div className="goal-large-says">{shown.says}</div> : null}
        </div>
      ) : null}
    </Sheet>
  )
}
