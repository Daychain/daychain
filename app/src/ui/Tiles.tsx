import type { CSSProperties } from "react"
import { hueOf, symbolCells } from "../identity"
import type { State } from "../states"
import { BrandMark } from "./BrandMark"
import { AgentFace, PersonFace, type FaceSize } from "./Faces"

type Size = 16 | 20 | 28 | 64

const FACE: Record<Size, FaceSize> = { 16: "s", 20: "s", 28: "m", 64: "x" }
/** An agent is known by its place in the team: "coder-2". Everybody else is a person, and "system" is Daychain itself. */
const SEAT = /^[a-z][a-z_]*-[1-9]\d*$/

/**
 * Who it is, for lists in which people and agents stand together, as the first protocol has them. What knows whether it
 * has an agent or a person takes `AgentFace` or `PersonFace`.
 */
export function AgentTile({ id, name, state, size = 20 }: { id: string; name: string; state?: State; size?: Size }) {
  if (id === "system") {
    return (
      <span className={`tile tile-${size} tile-brand`} aria-hidden="true">
        <BrandMark size={size * 0.6} />
      </span>
    )
  }
  return SEAT.test(id) ? <AgentFace id={id} name={name} state={state} size={FACE[size]} quiet /> : <PersonFace name={name} size={FACE[size]} quiet />
}

/** A workstream or the Orchestrator: a small pattern made from the name. */
export function SymbolTile({ name, size = 20, quiet = false }: { name: string; size?: Size; quiet?: boolean }) {
  const cells = symbolCells(name)
  return (
    <span className={`tile tile-${size} tile-symbol${quiet ? " tile-quiet" : ""}`} style={{ "--tile-hue": hueOf(name) } as CSSProperties} aria-hidden="true">
      <svg viewBox="0 0 14 14" width="70%" height="70%">
        {cells.map((on, i) => (on ? <rect key={i} x={(i % 3) * 5} y={Math.floor(i / 3) * 5} width="4" height="4" rx="1" fill="currentColor" /> : null))}
      </svg>
    </span>
  )
}
