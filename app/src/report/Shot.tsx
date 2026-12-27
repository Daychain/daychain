import { useEffect, useRef } from "react"
import type { Look } from "./look"
import { isCovered, paint, scaleFor, type Covers } from "./paint"

/** How many words are covered, for who cannot see the picture. */
export const coveredIn = (look: Look, covers: Covers): number => look.marks.filter((mark, i) => isCovered(mark, i, covers)).length

/** The picture as it goes into the file: the same function draws both. */
export function Shot({ look, covers, page }: { look: Look; covers: Covers; page: string }) {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const scale = scaleFor(look)
  useEffect(() => {
    const to = canvas.current?.getContext("2d")
    if (to) paint(to, look, covers, scale)
  }, [look, covers, scale])
  return <canvas ref={canvas} className="report-shot" width={Math.round(look.wide * scale)} height={Math.round(look.high * scale)} role="img" aria-label={`${page}, as a picture. ${coveredIn(look, covers)} texts in it are covered.`} />
}
