// Reads the page as a list of what is drawn on it: fields, signs and lines of text, each with its place. A picture for a
// report is made from this list and not from the screen, so that a word which nobody may see is never drawn at all.

import { secretsIn } from "../../../engine/src/secrets"
import { isOwn } from "./own"

export type Box = { x: number; y: number; w: number; h: number }
export type Shape = { kind: string; numbers: number[]; d: string }

export type Mark = { at: Box; clip: Box; alpha: number } & (
  | { is: "field"; round: number; fill: string | null; edge: { wide: number; colour: string } | null; sides: { side: "top" | "right" | "bottom" | "left"; wide: number; colour: string }[] }
  | { is: "sign"; shape: Shape; matrix: number[]; fill: string | null; stroke: { wide: number; colour: string; cap: string; join: string } | null }
  /** `safe`: the app wrote it itself. `never`: nobody can uncover it, because somebody typed it or it looks like a key. */
  | { is: "words"; text: string; font: string; colour: string; space: string; dots: boolean; safe: boolean; never: boolean }
  /** A picture of the product, or something the page only shows. What is on it is not known, so it is never drawn. */
  | { is: "picture"; round: number; colour: string }
)
export type Look = { wide: number; high: number; ground: string; marks: Mark[] }

const FOREIGN = new Set(["IMG", "VIDEO", "CANVAS", "IFRAME", "OBJECT", "EMBED", "PICTURE"])
const TYPED = new Set(["INPUT", "TEXTAREA", "SELECT"])
const SHAPES = new Set(["path", "circle", "ellipse", "rect", "line", "polyline", "polygon"])
const NUMBERS: Record<string, readonly string[]> = { circle: ["cx", "cy", "r"], ellipse: ["cx", "cy", "rx", "ry"], rect: ["x", "y", "width", "height", "rx"], line: ["x1", "y1", "x2", "y2"] }

const boxOf = ({ left, top, width, height }: DOMRect): Box => ({ x: left, y: top, w: width, h: height })
export function within(a: Box, b: Box): Box {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)]
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y }
}
const seen = ({ w, h }: Box): boolean => w > 1 && h > 1
const px = (value: string): number => parseFloat(value) || 0
/** Null for a colour that nobody sees. The last number is how much of it there is only after a fourth comma or a slash: a green without any blue ends with 0 too. */
export const colour = (value: string): string | null => (!value || value === "none" || value === "transparent" || /^rgba\(.*,\s*0(?:\.0+)?\)$|\/\s*0(?:\.0+)?%?\s*\)$/.test(value) ? null : value)

/** The lines of a text as they stand on the screen, each with the words in it. */
function linesOf(node: Text): { text: string; at: Box }[] {
  const range = document.createRange()
  range.selectNodeContents(node)
  const all = [...range.getClientRects()].filter(({ width }) => width > 0)
  if (!all.length) return []
  const tidy = (text: string): string => text.replace(/\s+/g, " ").trim()
  if (new Set(all.map(({ top }) => Math.round(top))).size === 1) return [{ text: tidy(node.data), at: boxOf(range.getBoundingClientRect()) }]
  const lines: { text: string; at: Box }[] = []
  for (const { index, 0: word } of node.data.matchAll(/\S+/g)) {
    range.setStart(node, index)
    range.setEnd(node, index + word.length)
    // A word that is broken in two stands where it begins: it is only drawn when the app wrote it.
    const [first] = range.getClientRects()
    if (!first) continue
    const last = lines.at(-1)
    if (last && Math.abs(last.at.y - first.top) < 2) (last.text += ` ${word}`), (last.at.w = first.right - last.at.x)
    else lines.push({ text: word, at: boxOf(first) })
  }
  return lines
}

export function lookAt(root: Element): Look {
  const [wide, high] = [window.innerWidth, window.innerHeight]
  const marks: Mark[] = []

  function field(element: Element, style: CSSStyleDeclaration, at: Box, clip: Box, alpha: number): void {
    const round = Math.min(px(style.borderTopLeftRadius), at.h / 2, at.w / 2)
    const sides = (["top", "right", "bottom", "left"] as const).flatMap((side) => {
      const [width, tone] = [px(style.getPropertyValue(`border-${side}-width`)), colour(style.getPropertyValue(`border-${side}-color`))]
      return width && tone && style.getPropertyValue(`border-${side}-style`) !== "none" ? [{ side, wide: width, colour: tone }] : []
    })
    const even = sides.length === 4 && sides.every((each) => each.wide === sides[0]!.wide && each.colour === sides[0]!.colour)
    // Many edges here are a shadow without a blur.
    const ring = /^(.+?\)) 0px 0px 0px ([\d.]+)px/.exec(style.boxShadow)
    const edge = even ? { wide: sides[0]!.wide, colour: sides[0]!.colour } : ring && colour(ring[1]!) ? { wide: px(ring[2]!), colour: ring[1]! } : null
    const fill = colour(style.backgroundColor)
    if (fill || edge || sides.length) marks.push({ is: "field", at, clip, alpha, round, fill, edge, sides: even ? [] : sides })
    if (FOREIGN.has(element.tagName)) marks.push({ is: "picture", at, clip, alpha, round, colour: style.color })
  }

  function sign(element: Element, style: CSSStyleDeclaration, clip: Box, alpha: number): void {
    const kind = element.tagName.toLowerCase()
    const matrix = (element as SVGGraphicsElement).getScreenCTM?.()
    if (!SHAPES.has(kind) || !matrix) return
    const points = kind.startsWith("poly") ? (element.getAttribute("points") ?? "").trim().split(/[\s,]+/).map(Number) : null
    const tone = colour(style.stroke)
    marks.push({
      is: "sign",
      at: boxOf(element.getBoundingClientRect()),
      clip,
      alpha,
      shape: { kind, numbers: points ?? (NUMBERS[kind] ?? []).map((name) => px(element.getAttribute(name) ?? style.getPropertyValue(name))), d: element.getAttribute("d") ?? "" },
      matrix: [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f],
      fill: colour(style.fill),
      stroke: tone ? { wide: px(style.strokeWidth), colour: tone, cap: style.strokeLinecap, join: style.strokeLinejoin } : null,
    })
  }

  const fontOf = (style: CSSStyleDeclaration) => ({ font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`, colour: style.color, space: style.letterSpacing === "normal" ? "0px" : style.letterSpacing })

  function words(node: Text, style: CSSStyleDeclaration, clip: Box, alpha: number, typed: boolean): void {
    if (!node.data.trim()) return
    const [safe, never] = [!typed && isOwn(node.data, node.parentElement), typed || secretsIn(node.data).length > 0]
    for (const { text, at } of linesOf(node)) {
      const visible = within(at, clip)
      if (!seen(visible)) continue
      marks.push({ is: "words", at, clip, alpha, ...fontOf(style), text: style.textTransform === "uppercase" ? text.toUpperCase() : text, dots: style.textOverflow === "ellipsis", safe: safe && !never, never })
    }
  }

  /** What stands in a field that somebody types into. Only what the app wrote there before is drawn. */
  function typedInto(element: Element, style: CSSStyleDeclaration, at: Box, clip: Box, alpha: number): void {
    const { type, checked, value, placeholder = "" } = element as HTMLInputElement
    if (type === "checkbox" || type === "radio") return void (checked && marks.push({ is: "field", at: { x: at.x + at.w / 4, y: at.y + at.h / 4, w: at.w / 2, h: at.h / 2 }, clip, alpha, round: type === "radio" ? at.h / 4 : 1, fill: style.color, edge: null, sides: [] }))
    const [text, own] = value ? ["", false] : [placeholder, isOwn(placeholder, null)]
    if (!value && !placeholder) return
    const [left, top, line] = [px(style.paddingLeft) + px(style.borderLeftWidth), px(style.paddingTop) + px(style.borderTopWidth), px(style.lineHeight) || px(style.fontSize) * 1.3]
    const inside = { x: at.x + left, y: element.tagName === "TEXTAREA" ? at.y + top : at.y + (at.h - line) / 2, w: at.w - left - px(style.paddingRight), h: line }
    marks.push({ is: "words", at: inside, clip: within(clip, at), alpha, ...fontOf(style), ...(value ? {} : { colour: getComputedStyle(element, "::placeholder").color || style.color }), text, dots: true, safe: own, never: !own })
  }

  function visit(element: Element, clip: Box, alpha: number, typed: boolean): void {
    const style = getComputedStyle(element)
    if (style.display === "none" || style.visibility === "hidden") return
    const own = alpha * (style.opacity === "" ? 1 : Number(style.opacity))
    if (own < 0.05) return
    if (element.namespaceURI?.endsWith("svg") && element.tagName.toLowerCase() !== "svg") {
      sign(element, style, clip, own)
      for (const child of element.children) visit(child, clip, own, typed)
      return
    }
    const at = boxOf(element.getBoundingClientRect())
    // `contents` has no place of its own, but what is in it has.
    if (style.display !== "contents" && seen(within(at, clip))) {
      field(element, style, at, clip, own)
      if (FOREIGN.has(element.tagName)) return
      if (TYPED.has(element.tagName)) return typedInto(element, style, at, clip, own)
    }
    const inner = style.overflowX !== "visible" && style.overflowX !== "" ? within(at, clip) : clip
    if (!seen(inner)) return
    const writes = typed || (element as HTMLElement).isContentEditable === true
    const above: Element[] = []
    for (const node of element.childNodes) {
      if (node instanceof Text) words(node, style, inner, own, writes)
      else if (node instanceof Element) {
        const { position, zIndex } = getComputedStyle(node)
        if (position !== "static" && Number(zIndex) > 0) above.push(node)
        else visit(node, inner, own, writes)
      }
    }
    for (const child of above) visit(child, inner, own, writes)
  }

  visit(root, { x: 0, y: 0, w: wide, h: high }, 1, false)
  return { wide, high, ground: getComputedStyle(document.body).backgroundColor, marks }
}
