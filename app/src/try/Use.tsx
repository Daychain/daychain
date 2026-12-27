import { IconExternalLink, IconLock, IconPlayerStop, IconRefresh } from "@tabler/icons-react"
import { useState } from "react"
import type { Id } from "@protocol"
import { openPage } from "../ask/confirm"
import { NeedsYes } from "../ask/NeedsYes"
import type { GoalNow } from "../goal/use"
import { useStore } from "../store"
import { useFactory } from "../here"
import { Button, IconButton } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { When } from "../ui/When"
import { LookFor } from "./LookFor"
import { Notes } from "./Notes"
import type { Note } from "./kept"
import { Pointing } from "./Pointing"
import type { Size, Spot } from "./place"
import type { Running } from "./running"
import { Stage } from "./Stage"
import { State } from "./State"
import type { Aim } from "./TryIt"
import type { ReactNode } from "react"

/** All about pointing that the product and its pictures have in common. */
export type Points = {
  on: boolean
  /** This person can say something here. Without it there is no button for it. */
  may: boolean
  aim: Aim | null
  /** The number of the next pin. */
  n: number
  near: Note | null
  notes: readonly Note[]
  onPress: () => void
  onPoint: (at: Spot) => void
  onShow: (note: Note) => void
  onForget: (n: number) => void
  onTalk: () => void
  /** What to fill in. Null on a phone, where it comes from the bottom. */
  box: ReactNode
}

export const PointButton = ({ on, may, onPress }: Pick<Points, "on" | "may" | "onPress">) =>
  may ? (
    <span data-points="">
      <Button pressed={on} onPress={onPress}>
        {on ? "Stop pointing" : "Something is not right"}
      </Button>
    </span>
  ) : null

type Props = {
  project: Id
  goal: { id: Id; title: string }
  now: GoalNow
  running: Running
  size: Size
  small: boolean
  pointing: Points
  onFrame: (at: { wide: number; high: number }) => void
  /** The rules of these pages do not let the copy stand in here. */
  shut: boolean
  onShut: () => void
  /** Leads to the pictures, when there are some. */
  onPictures?: () => void
}

/** The product itself, running, only for who opened it. */
export function Use({ project, goal, now, running, size, small, pointing, onFrame, shut, onShut, onPictures }: Props) {
  const factory = useFactory()
  const name = useStore(factory.app, ({ workstreams }) => workstreams.find(({ id }) => id === project)?.name) ?? "the product"
  const [turn, setTurn] = useState(0)
  const { now: copy } = running
  if (copy.is === "opening")
    return (
      <div className="try-body" data-size="phone">
        <div className="try-device try-opening" data-size="phone" aria-busy="true">
          <p role="status">{running.says || "The test copy starts."}</p>
        </div>
        <div className="try-side">
          {running.asks ? <NeedsYes ask={running.asks} /> : null}
          <p>It takes a moment. You can go on meanwhile, and it is here when you come back.</p>
          <LookFor points={now.points} agents={now.agents} />
        </div>
      </div>
    )
  if (copy.is !== "open")
    return (
      <div className="try-begin">
        {copy.is === "failed" ? (
          <div role="alert">
            <h2>The test copy did not start</h2>
            <p>
              {copy.said.what} {copy.said.now}
            </p>
          </div>
        ) : (
          <div>
            <h2>{copy.is === "ended" ? "The test copy closed by itself" : "Try it yourself"}</h2>
            <p>{copy.is === "ended" ? "Nothing of the product changed. Open a new one whenever you want." : "A copy of the product starts, only for you. Use it like a customer: nobody else sees it, and no mail goes out."}</p>
          </div>
        )}
        <div className="buttons">
          <Button kind="main" off={running.off} onPress={() => void running.open()}>
            {copy.is === "failed" ? "Try to start it again" : copy.is === "ended" ? "Open it again" : "Open the test copy"}
          </Button>
          {onPictures ? (
            <Button kind="bare" onPress={onPictures}>
              Look at the pictures
            </Button>
          ) : null}
        </div>
        <LookFor points={now.points} agents={now.agents} />
      </div>
    )
  const { url, at, opened, ends } = copy.copy
  const here = pointing.near?.place.on === "product" && pointing.near.place.size === size ? pointing.near : null
  return (
    <>
      <div className="try-bar">
        <span className="try-copy">
          <Icon of={IconLock} size={14} />
          <span>
            test copy of {name}, {at === null ? "opened" : "as of"} <When at={at ?? opened} withTime />
          </span>
        </span>
        <span className="try-acts">
          {shut ? null : <IconButton icon={IconRefresh} label="Back to its first page" onPress={() => setTurn((all) => all + 1)} />}
          <IconButton icon={IconExternalLink} label="Open it in the browser" onPress={() => openPage(url)} />
          <IconButton icon={IconPlayerStop} label="Close the test copy" onPress={() => void running.close()} />
          {shut ? null : <PointButton {...pointing} />}
        </span>
      </div>
      <div className="try-body" data-size={small ? "phone" : size}>
        {shut ? (
          <div className="try-begin" role="alert">
            <div>
              <h2>The copy runs, but not in here</h2>
              <p>The pages of this factory do not allow another page inside them. Nothing is wrong with the product: it is the same copy in the browser.</p>
            </div>
            <div className="buttons">
              <Button kind="main" onPress={() => openPage(url)}>
                Open it in the browser
              </Button>
            </div>
          </div>
        ) : (
          <Stage
            url={url}
            name={name}
            size={small ? "phone" : size}
            onPhone={small}
            turn={turn}
            onSize={onFrame}
            onShut={onShut}
            over={(frame) => (
              <Pointing on={pointing.on} at={pointing.aim?.spot ?? null} n={pointing.n} pins={here ? [{ ...here.place, n: here.n, says: here.text }] : []} near={here?.n} onPoint={pointing.onPoint}>
                {frame}
              </Pointing>
            )}
          />
        )}
        <div className="try-side">
          {pointing.box ?? (
            <>
              <section className="try-part">
                <h2>{goal.title}</h2>
                <p>Use it like a customer. Nobody else sees it, and no mail goes out.</p>
                <p className="try-quiet">
                  It closes by itself at <When at={ends} />.
                </p>
              </section>
              <Notes project={project} notes={pointing.notes} tasks={now.goal.data?.tasks ?? []} agents={now.agents} near={pointing.near?.n ?? null} onShow={pointing.onShow} onForget={pointing.onForget} onTalk={pointing.onTalk} />
              <LookFor points={now.points} agents={now.agents} />
              <State key={`${copy.copy.start} ${copy.copy.day}`} copy={copy.copy} off={running.off} onBegin={(begin) => void running.open(begin)} />
            </>
          )}
        </div>
      </div>
    </>
  )
}
