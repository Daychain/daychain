// The product as it is in this goal, inside the app: to use it like a customer, to point at what is not right, to see it
// beside how it was, and to see how it was tried.

import { useEffect, useMemo, useRef, useState } from "react"
import type { ScreenProps } from "../tabs"
import { useList } from "../calls"
import { useFactory } from "../here"
import { Pane } from "../goal/Pane"
import { Reading } from "../goal/Reading"
import { toTalk } from "../goal/toTalk"
import { useGoalNow, type GoalNow } from "../goal/use"
import type { GoalPicture } from "../goal/words"
import { usePick, useTabDraft } from "../remember"
import { isOver } from "../states"
import { useStore } from "../store"
import { say, useViewport } from "../ui"
import { Segments } from "../ui/Choices"
import { Empty } from "../ui/Empty"
import { Loading } from "../ui/Loading"
import { scenesOf } from "./scenes"
import { Film } from "./Film"
import { useNotes, type Note } from "./kept"
import { OldNew } from "./OldNew"
import { isView, viewOf, wanted, wantedKey, type View } from "./open"
import { oldAndNew } from "./pairs"
import { PicturesView } from "./PicturesView"
import { picturesOf, SIZE_NAMES, type Place, type Size, type Spot } from "./place"
import { Remark } from "./Remark"
import { useRunning } from "./running"
import { useSending, type Whom } from "./send"
import { Use } from "./Use"
import "../styles/try.css"

export function TryIt({ project, arg: goal }: ScreenProps) {
  const now = useGoalNow(project, goal)
  if (!now.goal.data)
    return (
      <Pane keep={`${project}/goal-try/${goal}`}>
        <Reading got={now.goal} shape="result" what="This goal" works="The other goals of the project.">
          {() => null}
        </Reading>
      </Pane>
    )
  return <Whole project={project} read={now.goal.data} now={now} />
}

const NAMES: Record<View, string> = { use: "Use it", pictures: "Pictures", beside: "Old and new", film: "How it was tried" }
const SIZES = (["phone", "tablet", "computer"] as const).map((id) => ({ id, name: SIZE_NAMES[id] }))
const isSize = (value: unknown): value is Size => SIZES.some(({ id }) => id === value)

/** What somebody points at now. `null`: the pointer is a pin, and stands nowhere yet. */
export type Aim = { spot: Spot | null }

function Whole({ project, read, now }: { project: string; read: GoalPicture; now: GoalNow }) {
  const factory = useFactory()
  const { goal } = read
  const keep = `${project}/${goal.id}`
  const small = useViewport() === "phone"
  const running = useRunning(project, goal.id)
  const [proof] = useList("proof.list", { project, goal: goal.id, limit: 200 })
  const [checks] = useList("validations.list", { project, goal: goal.id, limit: 20 })
  const pictures = useMemo(() => picturesOf(now.points), [now.points])
  const pairs = useMemo(() => oldAndNew(now.points, proof.data?.items ?? [], read.validation, checks.data?.items ?? []), [now.points, proof.data, read.validation, checks.data])
  const scenes = useMemo(() => scenesOf(now.points, read.contract?.assertions ?? []), [now.points, read.contract])

  // ── Which part shows ─────────────────────────────────────────────────────────
  const views: View[] = [...(running.drawn ? (["use"] as const) : []), ...(pictures.length ? (["pictures"] as const) : []), ...(pairs.length ? (["beside"] as const) : []), ...(scenes.length ? (["film"] as const) : [])]
  // Until both are known the wrong part would show first, and then give way to the right one.
  const early = running.can === "unknown" || now.proof?.is === "loading"
  const [chosen, choose] = usePick<View>(viewOf(project, goal.id), "use", isView)
  const view = views.includes(chosen) ? chosen : views[0]
  const [size, setSize] = usePick<Size>(`try-size/${keep}`, "phone", isSize)
  const [picture, setPicture] = usePick<string>(`try-picture/${keep}`, "")
  const shown = pictures.find(({ seen }) => seen.id === picture) ?? pictures[0]

  const key = wantedKey(factory, project, goal.id)
  const wants = useStore(wanted, (all) => all.includes(key))
  const { drawn, off, now: copy, open } = running
  useEffect(() => {
    if (!wants || !drawn || off) return
    wanted.set((all) => all.filter((each) => each !== key))
    if (copy.is !== "open" && copy.is !== "opening") void open()
  })

  // ── Pointing ─────────────────────────────────────────────────────────────────
  const sending = useSending(project, goal, isOver(goal), view === "use" ? "product" : "picture")
  const { notes, next, add, forget } = useNotes(project, goal.id)
  const [aim, setAim] = useState<Aim | null>(null)
  const [near, setNear] = useState<Note | null>(null)
  const [words, setWords] = useTabDraft(`${project}/goal-try/${goal.id}`)
  const [picked, pick] = useState<Whom | null>(null)
  const whom = picked && sending.ways.includes(picked) ? picked : (sending.ways[0] ?? "goal")
  const frame = useRef({ wide: 0, high: 0 })
  /** The address of a copy that these pages may not show. */
  const [barred, setBarred] = useState<string | null>(null)
  const address = copy.is === "open" ? copy.copy.url : null
  const shut = address !== null && barred === address
  const points = aim !== null && (view === "use" ? copy.is === "open" && !shut : view === "pictures")
  const place: Place | null = !points || !aim?.spot ? null : view === "use" ? { ...aim.spot, on: "product", size, ...frame.current } : shown ? { ...aim.spot, on: "picture", picture: shown.seen.id, run: shown.seen.run, sha256: shown.seen.sha256, at: shown.seen.at, title: shown.title, n: shown.point?.n ?? null } : null

  const stop = (): void => {
    setAim(null)
    // The button that began it is the place to go on from.
    requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-points] button")?.focus())
  }
  const begin = (): void => {
    setNear(null)
    setAim(aim ? null : { spot: null })
  }
  const send = async (): Promise<void> => {
    if (!place) return
    const went = await sending.send(whom, words, place)
    if (!went) return
    add({ n: next, text: words.trim(), at: Date.now(), place, ...went })
    setWords("")
    stop()
    say(whom === "goal" ? `Note ${next} is with the team` : `Note ${next} is noted for later`)
  }
  const show = (note: Note): void => {
    if (near?.n === note.n) return setNear(null)
    setAim(null)
    setNear(note)
    if (note.place.on === "product") {
      setSize(note.place.size)
      if (views.includes("use")) choose("use")
    } else {
      setPicture(note.place.picture)
      choose("pictures")
    }
  }
  const box = points ? (
    <Remark place={place} small={small} words={words} onWords={setWords} ways={sending.ways} says={sending.says} whom={whom} onWhom={pick} off={sending.off} busy={sending.busy} news={sending.news} asks={sending.asks} told={sending.told} onSend={() => void send()} onNever={stop} />
  ) : null
  const pointing = { on: points, may: sending.ways.length > 0, aim, n: next, near, notes, onPress: begin, onPoint: (spot: Spot) => setAim({ spot }), onShow: show, onForget: forget, onTalk: () => toTalk(factory, project, goal.id), box: small ? null : box }

  return (
    <div className="try" onKeyDown={(event) => event.key === "Escape" && points && !sending.busy && (event.stopPropagation(), stop())}>
      <Pane keep={`${project}/goal-try/${goal.id}`} wide foot={small && box ? box : undefined}>
        <Reading got={now.goal} shape="result" what="This goal" works="The other goals of the project.">
          {() => early ? (
            <Loading shape="result" what="What can be tried" />
          ) : (
            <>
              <div className="try-views">
                {views.length > 1 ? (
                  <Segments
                    label="What to look at"
                    of={views.map((id) => ({ id, name: NAMES[id] }))}
                    value={view!}
                    onChoose={(id) => {
                      setAim(null)
                      setNear(null)
                      choose(id)
                    }}
                  />
                ) : null}
                {view === "use" && copy.is === "open" && !small && !shut ? <Segments label="Size of the window" of={SIZES} value={size} onChoose={setSize} /> : null}
              </div>
              {view === "use" ? (
                <Use project={project} goal={goal} now={now} running={running} size={size} small={small} pointing={pointing} onFrame={(at) => (frame.current = at)} shut={shut} onShut={() => setBarred(address)} onPictures={pictures.length ? () => choose("pictures") : undefined} />
              ) : view === "pictures" ? (
                <PicturesView project={project} now={now} pictures={pictures} shown={shown!} onPicture={setPicture} pointing={pointing} can={running.can} />
              ) : view === "beside" ? (
                <OldNew
                  project={project}
                  keep={keep}
                  pairs={pairs}
                  onPoint={
                    pointing.may
                      ? ({ after }) => {
                          setPicture(after.id)
                          choose("pictures")
                          setAim({ spot: null })
                        }
                      : undefined
                  }
                />
              ) : view === "film" && now.proof?.is !== "failed" ? (
                <Film project={project} check={read.validation!} scenes={scenes} agents={now.agents} />
              ) : now.proof?.is === "failed" ? (
                <Reading got={now.proof} shape="result" what="What was seen" works="The goal itself, its plan and its talk." inside>
                  {() => null}
                </Reading>
              ) : (
                <Empty title="There is nothing to try yet">As soon as something was made and somebody tried it, you see it here and can point at what is not right.</Empty>
              )}
            </>
          )}
        </Reading>
      </Pane>
    </div>
  )
}
