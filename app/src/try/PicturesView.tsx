import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react"
import type { Id } from "@protocol"
import type { Can } from "../calls"
import { useShot } from "../goal/shots"
import { OpenIt } from "../goal/OpenIt"
import { Shot } from "../goal/Pictures"
import type { GoalNow } from "../goal/use"
import { noIds } from "../goal/words"
import { IconButton } from "../ui/Button"
import { When } from "../ui/When"
import { LookFor } from "./LookFor"
import { Notes } from "./Notes"
import { Pointing } from "./Pointing"
import type { Shown } from "./place"
import { PointButton, type Points } from "./Use"

type Props = {
  project: Id
  now: GoalNow
  pictures: readonly Shown[]
  shown: Shown
  onPicture: (id: Id) => void
  pointing: Points
  /** Whether a copy can be opened here. If not, the pictures are what there is. */
  can: Can
}

/** The product as it was seen in the last check, one picture at a time. Pointing works as in the running copy. */
export function PicturesView({ project, now, pictures, shown, onPicture, pointing, can }: Props) {
  const { shot } = useShot(project, shown.seen)
  const at = pictures.indexOf(shown)
  const turn = (by: number): void => onPicture(pictures[(at + by + pictures.length) % pictures.length]!.seen.id)
  // Not while somebody points: the pin stands on this picture.
  const still = pointing.on && pointing.aim?.spot ? "First send your note, or leave it" : undefined
  const mine = pointing.notes.flatMap((note) => (note.place.on === "picture" && note.place.sha256 === shown.seen.sha256 ? [{ x: note.place.x, y: note.place.y, n: note.n, says: note.text }] : []))
  return (
    <>
      <div className="try-bar">
        <span className="try-copy">
          <span>
            Picture {at + 1} of {pictures.length}, from <When at={shown.seen.at} withTime />
          </span>
        </span>
        <span className="try-acts">
          {pictures.length > 1 ? (
            <>
              <IconButton icon={IconChevronLeft} label="The picture before" off={still} onPress={() => turn(-1)} />
              <IconButton icon={IconChevronRight} label="The next picture" off={still} onPress={() => turn(1)} />
            </>
          ) : null}
          {shot ? <PointButton {...pointing} /> : null}
        </span>
      </div>
      <div className="try-body" data-size={shot?.shape === "phone" ? "phone" : "computer"}>
        <div className="try-room">
          {shot ? (
            <div className="try-device" data-size={shot.shape === "phone" ? "phone" : "computer"} data-picture="">
              <Pointing on={pointing.on} at={pointing.aim?.spot ?? null} n={pointing.n} pins={mine} near={pointing.near?.n} onPoint={pointing.onPoint}>
                <img src={shot.url} alt={shown.seen.note || shown.title} draggable={false} />
              </Pointing>
            </div>
          ) : (
            <Shot project={project} seen={shown.seen} alt={shown.title} />
          )}
        </div>
        <div className="try-side">
          {pointing.box ?? (
            <>
              <section className="try-part">
                <h2>{shown.title}</h2>
                {shown.point?.verdict?.observed ? <p>{noIds(shown.point.verdict.observed, now.names)}</p> : null}
                {can === "no" || can === "role" ? (
                  <p className="try-quiet">
                    {can === "role" ? "Your role does not allow you to open the product itself." : "The product cannot run here yet."} These pictures were made when it was tried the last time{pointing.may ? ", and you can point at them" : ""}.
                  </p>
                ) : null}
              </section>
              {can === "no" ? <OpenIt project={project} /> : null}
              <Notes project={project} notes={pointing.notes} tasks={now.goal.data?.tasks ?? []} agents={now.agents} near={pointing.near?.n ?? null} onShow={pointing.onShow} onForget={pointing.onForget} onTalk={pointing.onTalk} />
              <LookFor points={now.points} agents={now.agents} pictures={pictures} at={shown} onPicture={({ seen }) => onPicture(seen.id)} />
            </>
          )}
        </div>
      </div>
    </>
  )
}
