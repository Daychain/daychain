// Draws what `look.ts` read. A covered word is not drawn and then hidden: its text never reaches the picture, so there is
// nothing in the file that somebody could bring back. What a person covers by hand replaces the pixels under it.

import type { Box, Look, Mark, Shape } from "./look"
import { within } from "./look"

export type Covers = {
  /** The words that were uncovered by hand, by their place in the list. */
  shown: ReadonlySet<number>
  /** What was covered by hand. */
  over: readonly Box[]
}
export const NO_COVERS: Covers = { shown: new Set(), over: [] }

/** Whether this mark stands in the picture as a bar. */
export const isCovered = (mark: Mark, index: number, { shown }: Covers): boolean => mark.is === "words" && !mark.safe && (mark.never || !shown.has(index))

/** The bar in place of a line of text. It is a little lower than the line, so that lines do not grow together. */
export function barOf({ at, clip }: Mark): Box {
  const high = Math.max(4, at.h * 0.56)
  return within({ x: at.x, y: at.y + (at.h - high) / 2, w: at.w, h: high }, clip)
}

function trace({ kind, numbers: n, d }: Shape): Path2D {
  if (kind === "path") return new Path2D(d)
  const path = new Path2D()
  const at = (i: number): number => n[i] ?? 0
  if (kind === "circle") path.arc(at(0), at(1), at(2), 0, Math.PI * 2)
  else if (kind === "ellipse") path.ellipse(at(0), at(1), at(2), at(3), 0, 0, Math.PI * 2)
  else if (kind === "rect") path.roundRect(at(0), at(1), at(2), at(3), at(4))
  else {
    for (let i = 0; i + 1 < n.length; i += 2) i ? path.lineTo(at(i), at(i + 1)) : path.moveTo(at(i), at(i + 1))
    if (kind === "polygon") path.closePath()
  }
  return path
}

function draw(to: CanvasRenderingContext2D, mark: Mark, covered: boolean): void {
  const { at, clip } = mark
  const round = (box: Box, by: number): void => (to.beginPath(), to.roundRect(box.x, box.y, box.w, box.h, Math.max(0, by)))
  if (mark.is === "field") {
    round(at, mark.round)
    if (mark.fill) (to.fillStyle = mark.fill), to.fill()
    if (mark.edge) {
      const half = mark.edge.wide / 2
      round({ x: at.x + half, y: at.y + half, w: at.w - mark.edge.wide, h: at.h - mark.edge.wide }, mark.round - half)
      ;(to.strokeStyle = mark.edge.colour), (to.lineWidth = mark.edge.wide), to.stroke()
    }
    for (const { side, wide, colour } of mark.sides) {
      to.fillStyle = colour
      if (side === "top" || side === "bottom") to.fillRect(at.x, side === "top" ? at.y : at.y + at.h - wide, at.w, wide)
      else to.fillRect(side === "left" ? at.x : at.x + at.w - wide, at.y, wide, at.h)
    }
  } else if (mark.is === "sign") {
    const path = trace(mark.shape)
    to.transform(...(mark.matrix as [number, number, number, number, number, number]))
    if (mark.fill) (to.fillStyle = mark.fill), to.fill(path)
    if (mark.stroke) {
      ;(to.strokeStyle = mark.stroke.colour), (to.lineWidth = mark.stroke.wide), (to.lineCap = mark.stroke.cap as CanvasLineCap), (to.lineJoin = mark.stroke.join as CanvasLineJoin)
      to.stroke(path)
    }
  } else if (mark.is === "picture" || covered) {
    const bar = mark.is === "picture" ? at : barOf(mark)
    to.globalAlpha *= mark.is === "picture" ? 0.18 : 0.3
    round(bar, mark.is === "picture" ? mark.round : bar.h / 4)
    ;(to.fillStyle = mark.colour), to.fill()
  } else {
    ;(to.font = mark.font), (to.fillStyle = mark.colour), (to.textBaseline = "alphabetic")
    if ("letterSpacing" in to) to.letterSpacing = mark.space
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = to.measureText(mark.text)
    const room = clip.x + clip.w - at.x
    let text = mark.text
    if (mark.dots && at.w > room + 1) while (text && to.measureText(`${text}…`).width > room) text = text.slice(0, -1).trimEnd()
    to.fillText(text === mark.text ? text : `${text}…`, at.x, at.y + (at.h - up - down) / 2 + up)
  }
}

/** The whole picture, `scale` times as large as the page. */
export function paint(to: CanvasRenderingContext2D, look: Look, covers: Covers, scale: number): void {
  to.setTransform(scale, 0, 0, scale, 0, 0)
  ;(to.globalAlpha = 1), (to.fillStyle = look.ground), to.fillRect(0, 0, look.wide, look.high)
  look.marks.forEach((mark, i) => {
    to.save()
    to.beginPath()
    to.rect(mark.clip.x, mark.clip.y, mark.clip.w, mark.clip.h)
    to.clip()
    to.globalAlpha = mark.alpha
    draw(to, mark, isCovered(mark, i, covers))
    to.restore()
  })
  for (const { x, y, w, h } of covers.over) {
    // First away, then filled: nothing of what was there shines through.
    to.clearRect(x, y, w, h)
    ;(to.globalAlpha = 1), (to.fillStyle = "gray"), to.fillRect(x, y, w, h)
  }
}

/** Never larger than this, however large the window is. */
const MOST = 4_096
export const scaleFor = ({ wide }: Pick<Look, "wide">): number => Math.min(Math.max(1, Math.min(window.devicePixelRatio || 1, 2)), MOST / wide)

/** The picture as a file, as it was shown. */
export async function fileOf(look: Look, covers: Covers): Promise<Blob> {
  const canvas = document.createElement("canvas")
  const scale = scaleFor(look)
  ;[canvas.width, canvas.height] = [Math.round(look.wide * scale), Math.round(look.high * scale)]
  const to = canvas.getContext("2d")
  if (!to) throw new Error("This browser makes no picture.")
  paint(to, look, covers, scale)
  return new Promise((done, no) => canvas.toBlob((blob) => (blob ? done(blob) : no(new Error("This browser makes no picture."))), "image/png"))
}
