import type { CSSProperties } from "react"
import { initial } from "../identity"
import type { FaceSize } from "../ui/Faces"
import { useHue } from "./colour"

/** The square of a factory in the colour that the person gave it. `FactoryTile` knows only the one that comes from the name. */
export function Tile({ id, name, own, size = "l" }: { id: string; name: string; own?: number; size?: FaceSize }) {
  const hue = useHue(id, name, own)
  return (
    <span className={`face face-${size} face-factory tile`} style={{ "--tile-hue": hue } as CSSProperties} aria-hidden="true">
      {initial(name)}
    </span>
  )
}
