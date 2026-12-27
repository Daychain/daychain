import type { CSSProperties, ReactNode } from "react"
import { HUES, hash, hueOf, initial } from "../identity"
import { STATES, type State } from "../states"

/** 18, 28, 36 and 52 pixels at the normal text size. Below 24 a face has no eyes. */
export type FaceSize = "s" | "m" | "l" | "x"

// Five shapes, two of them also mirrored. Each in a field of 40 by 40, with the middle between the eyes.
const SHAPES = [
  { d: "M4 9a5 5 0 0 1 5-5h11a16 16 0 0 1 16 16v11a5 5 0 0 1-5 5H20A16 16 0 0 1 4 20Z", x: 20, y: 20 },
  { d: "M4 31V20a16 16 0 0 1 32 0v11a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Z", x: 20, y: 21 },
  { d: "M4 9v11a16 16 0 0 0 32 0V9a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5Z", x: 20, y: 18 },
  { d: "M13 4h14a9 9 0 0 1 9 9v14a9 9 0 0 1-9 9H13a9 9 0 0 1-9-9V13a9 9 0 0 1 9-9Z", x: 20, y: 19 },
  { d: "M9 4h11a16 16 0 0 1 0 32H9a5 5 0 0 1-5-5V9a5 5 0 0 1 5-5Z", x: 18, y: 19 },
  { d: "M36 9a5 5 0 0 0-5-5H20A16 16 0 0 0 4 20v11a5 5 0 0 0 5 5h11a16 16 0 0 0 16-16Z", x: 20, y: 20 },
  { d: "M31 4H20a16 16 0 0 0 0 32h11a5 5 0 0 0 5-5V9a5 5 0 0 0-5-5Z", x: 22, y: 19 },
] as const

// 56 faces in a row in which neighbours differ in shape and in colour. Each kind of work begins at its own place, with
// room for as many of its kind as a factory has at once. The foreman is the D of Daychain, and Quin is the foreman.
const COUNT = SHAPES.length * HUES.length
const START: Record<string, number> = { coder: 0, signer: 13, orchestrator: 18, foreman: 18, quin: 18, reviewer: 19, tester: 30, rescuer: 36, planner: 40, user_tester: 45, senior: 50, explorer: 53 }

/** The shape and the hue of an agent. The place in the team ("coder-2") gives both, so a face stays the same for good. */
export function faceOf(id: string): { shape: (typeof SHAPES)[number]; hue: number } {
  const [, work, seat] = /^(.*?)(?:-([1-9]\d*))?$/s.exec(id)!
  const at = ((START[work!] ?? hash(work!)) + Number(seat ?? 1) - 1) % COUNT
  return { shape: SHAPES[at % SHAPES.length]!, hue: HUES[(at * 5) % HUES.length]! }
}

const eyes = (x: number, y: number, open: boolean): ReactNode =>
  [x - 6, x + 6].map((at) => (open ? <ellipse key={at} cx={at} cy={y} rx="2.7" ry="3.9" /> : <path key={at} className="face-shut" d={`M${at - 3.2} ${y}q3.2 2.8 6.4 0`} />))

type AgentProps = {
  /** The place in the team, for example "coder-2". */
  id: string
  name: string
  /** What it does now: the eyes are open while it works. Leave it out when it is not known, and the face has no eyes. */
  state?: State
  size?: FaceSize
  /** An agent of somebody else: a dashed edge in place of the full shape. */
  guest?: boolean
  /** The name stands beside it already, so a screen reader hears it once. */
  quiet?: boolean
}

/** An agent: a flat shape in one calm colour with two eyes, so that you know who speaks without reading the name. */
export function AgentFace({ id, name, state, size = "m", guest = false, quiet = false }: AgentProps) {
  const { shape, hue } = faceOf(id)
  return (
    <span
      className={`face face-${size}${guest ? " face-guest" : ""}`}
      style={{ "--tile-hue": hue } as CSSProperties}
      role={quiet ? undefined : "img"}
      aria-label={quiet ? undefined : state ? `${name}, ${STATES[state].word.toLowerCase()}` : name}
      aria-hidden={quiet || undefined}
    >
      <svg viewBox="0 0 40 40">
        <path className="face-skin" d={shape.d} />
        {size === "s" || !state ? null : <g className="face-eyes">{eyes(shape.x, shape.y, state === "working")}</g>}
      </svg>
    </span>
  )
}

/** A person: a circle with the first letter. */
export function PersonFace({ name, size = "m", quiet = false }: { name: string; size?: FaceSize; quiet?: boolean }) {
  return (
    <span className={`face face-${size} face-person`} role={quiet ? undefined : "img"} aria-label={quiet ? undefined : name} aria-hidden={quiet || undefined}>
      {initial(name)}
    </span>
  )
}

/** A factory: a rounded square with the first letter. The name always stands beside it. */
export function FactoryTile({ name, size = "m" }: { name: string; size?: FaceSize }) {
  return (
    <span className={`face face-${size} face-factory tile`} style={{ "--tile-hue": hueOf(name) } as CSSProperties} aria-hidden="true">
      {initial(name)}
    </span>
  )
}

export type Who = { id: string; name: string; person?: boolean; guest?: boolean }

const MOST = 4

/** Who is at something together: up to four faces, and how many more. It is read out as one line of names. */
export function Faces({ of }: { of: readonly Who[] }) {
  if (!of.length) return null
  const more = of.length - MOST
  return (
    <span className="faces" role="img" aria-label={of.map((who) => who.name).join(", ")}>
      {of.slice(0, MOST).map((who) => (who.person ? <PersonFace key={who.id} name={who.name} size="s" quiet /> : <AgentFace key={who.id} id={who.id} name={who.name} size="s" guest={who.guest} quiet />))}
      {more > 0 ? <span className="faces-more">+{more}</span> : null}
    </span>
  )
}
