import { IconPlayerPause, IconPlayerPlay, IconPlayerSkipBack, IconPlayerSkipForward } from "@tabler/icons-react"
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import type { Id } from "@protocol"
import { useFile, useList, wordsOf } from "../calls"
import { useName } from "../ask/name"
import { useFactory } from "../here"
import { Shot } from "../goal/Pictures"
import { TextOf } from "../goal/TextOf"
import { By } from "../goal/Who"
import { keptAs, seenHow, type Agent, type Check, type Seen } from "../goal/words"
import { typeOf } from "../tabs"
import { Button, IconButton } from "../ui/Button"
import { Loading } from "../ui/Loading"
import { StateWord } from "../ui/StateMark"
import { Window } from "../ui/Window"
import { lengthOf, type Scene } from "./scenes"

type Props = { project: Id; check: Check; scenes: readonly Scene[]; agents: readonly Agent[] }

const isText = ({ kind }: Seen): boolean => ["command", "http", "log", "network"].includes(kind)

/** Whoever tried the points, when only one did at that time, and its try. The record of a check does not say it itself. */
function useTester(project: Id, check: Check): { id: number; agent: string } | null {
  const [tries] = useList("attempts.list", { project, limit: 200 })
  const until = check.ended ?? check.started
  const there = (tries.data?.items ?? []).filter((each) => each.step === "user_tester" && each.started <= check.started && (each.ended ?? Infinity) >= until)
  return there.length === 1 ? there[0]! : null
}

/** How the points were tried the last time, scene after scene. It plays when somebody presses play, and never by itself. */
export function Film({ project, check, scenes, agents }: Props) {
  const factory = useFactory()
  const [at, setAt] = useState(0)
  const [plays, setPlays] = useState(false)
  const [read, setRead] = useState<Seen | null>(null)
  /** The recording that cannot be played. It would never end, so its step has the time of a picture. */
  const [mute, setMute] = useState<Id | null>(null)
  const tester = useTester(project, check)
  const now = Math.min(at, scenes.length - 1)
  const scene = scenes[now]!
  const { point, seen, part, given, surface } = scene
  const last = now === scenes.length - 1

  useEffect(() => {
    // A recording has its own end, and the film goes on then.
    if (!plays || (seen?.kind === "video" && mute !== seen.id)) return
    const next = setTimeout(() => (last ? setPlays(false) : setAt(now + 1)), lengthOf(scene))
    return () => clearTimeout(next)
  }, [plays, now, last, scene, seen, mute])

  const go = (to: number): void => {
    setPlays(false)
    setAt(Math.min(scenes.length - 1, Math.max(0, to)))
  }
  const play = (): void => {
    if (!plays && last) setAt(0)
    setPlays(!plays)
  }
  const keys = (event: KeyboardEvent): void => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!by || (event.target as HTMLElement).closest("video")) return
    event.preventDefault()
    go(now + by)
  }
  const points = [...new Map(scenes.map((each) => [each.point.id, each.point])).values()]
  const texts = point.proof.filter(isText)
  const name = tester ? (agents.find(({ id }) => id === tester.agent)?.name ?? null) : null
  return (
    <section className="try-film" aria-label="How it was tried" onKeyDown={keys}>
      <div className="try-scene" data-seen={seen ? "" : undefined}>
        {seen ? (
          <div className="try-screen">{seen.kind === "video" ? <Recording key={seen.id} project={project} seen={seen} plays={plays} onEnd={() => plays && (last ? setPlays(false) : setAt(now + 1))} onNone={() => setMute(seen.id)} /> : <Shot key={seen.id} project={project} seen={seen} alt={seen.note || point.title} />}</div>
        ) : null}
        <div className="try-player">
          <IconButton icon={IconPlayerSkipBack} label="The step before" off={now === 0 ? "This is the first step" : undefined} onPress={() => go(now - 1)} />
          <Button icon={plays ? IconPlayerPause : IconPlayerPlay} onPress={play}>
            {plays ? "Stop" : last ? "Play it again" : "Play"}
          </Button>
          <IconButton icon={IconPlayerSkipForward} label="The next step" off={last ? "This is the last step" : undefined} onPress={() => go(now + 1)} />
          <ol className="try-steps" aria-label="Steps">
            {scenes.map((each, i) => (
              <li key={each.key}>
                <button type="button" aria-label={`Step ${i + 1}: ${each.point.title}`} aria-current={i === now ? "step" : undefined} data-over={i < now || undefined} data-state={each.point.state} onClick={() => go(i)} />
              </li>
            ))}
          </ol>
        </div>
        <div className="try-words" aria-live={plays ? "off" : "polite"}>
          <p className="try-quiet">
            Point {point.n} of {points.length}
            {part ? `, picture ${part.at} of ${part.of}` : ""}
          </p>
          <h2>{point.title}</h2>
          <dl>
            {given ? (
              <>
                <dt>Prepared first</dt>
                <dd>{given}</dd>
              </>
            ) : null}
            <dt>What was looked for</dt>
            <dd>{point.behaviour}</dd>
            <dt>What was seen</dt>
            <dd>{point.verdict?.observed || "Nothing was written down about it."}</dd>
          </dl>
          <p className="try-stand">
            <StateWord of={point.state} /> <span>{point.how}</span>
          </p>
          {texts.length ? (
            <div className="buttons">
              {texts.map((each) => (
                <Button key={each.id} onPress={() => (setPlays(false), setRead(each))}>
                  {keptAs(each.kind)}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div className="try-by">
        <By who={name ? { kind: "agent", id: tester!.agent, name } : null} at={check.ended ?? check.started}>
          {point.how === seenHow(surface) ? null : `${seenHow(surface)}.`}
        </By>
        {tester && typeOf(`try:${tester.id}`) ? (
          <Button kind="bare" onPress={() => factory.bench.open(`try:${tester.id}`, { ws: project })}>
            Every step it took
          </Button>
        ) : null}
      </div>
      <Window open={read !== null} onClose={() => setRead(null)} title={read ? keptAs(read.kind) : ""}>
        {read ? <TextOf project={project} seen={read} /> : null}
      </Window>
    </section>
  )
}

/** A recording that was kept. A browser that cannot play its kind says so in words, and never shows an empty frame. */
function Recording({ project, seen, plays, onEnd, onNone }: { project: Id; seen: Seen; plays: boolean; onEnd: () => void; onNone: () => void }) {
  const name = useName()
  const { url, why } = useFile("proof.get", { project, run: seen.run, proof: seen.id })
  const [bad, setBad] = useState(false)
  const video = useRef<HTMLVideoElement | null>(null)
  const none = useRef(onNone)
  none.current = onNone
  const gone = bad || why !== null
  useEffect(() => {
    if (gone) none.current()
  }, [gone])
  useEffect(() => {
    // Refused is as good as not pressed: the recording has a button of its own.
    if (plays) void video.current?.play()?.catch(() => {})
    else video.current?.pause()
  }, [plays, url])
  if (gone) return <p className="try-none">{bad ? "This recording cannot be played here. What was seen stands beside it." : `The recording is not here. ${wordsOf(why!, name).what}`}</p>
  if (!url) return <Loading shape="result" what="The recording" />
  return <video ref={video} src={url} controls muted playsInline onEnded={onEnd} onError={() => setBad(true)} aria-label={seen.note || "Recording"} />
}
