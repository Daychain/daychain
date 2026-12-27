// A logo comes from somebody's files and is shown to people. An .svg can hold a
// program or load something, in many spellings, so only a short list of plain
// drawing is let through.

import type { ResolvedFactory } from "./contract"
import { textOf } from "./files"

const ELEMENTS = new Set("svg g defs symbol use title desc path rect circle ellipse line polyline polygon linearGradient radialGradient stop clipPath mask".split(" "))
const ATTRIBUTES = new Set(("id class role version viewBox preserveAspectRatio width height x y x1 y1 x2 y2 cx cy r rx ry fx fy d points pathLength transform style color opacity display visibility overflow"
  + " fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset paint-order shape-rendering vector-effect"
  + " gradientUnits gradientTransform spreadMethod offset stop-color stop-opacity clip-path clip-rule clipPathUnits mask maskUnits maskContentUnits mask-type aria-label aria-hidden aria-labelledby focusable xml:space").split(" "))
const SPACES: Record<string, string> = { xmlns: "http://www.w3.org/2000/svg", "xmlns:xlink": "http://www.w3.org/1999/xlink" }
/** A tag, or one of the harmless things around them. What is left between them may only be text. */
const PIECE = /<\?xml [^?<>]*\?>|<!DOCTYPE svg(?: PUBLIC "[^"<>]*" "[^"<>]*")?\s*>|<!--(?:[^->]|-(?!-))*-->|<\/?([A-Za-z]+)((?:\s+[A-Za-z][\w:-]*\s*=\s*(?:"[^"<&]*"|'[^'<&]*'))*)\s*\/?>/g

function isPlain(text: string): boolean {
  if (/[<&]/.test(text.replace(PIECE, ""))) return false
  return [...text.matchAll(PIECE)].every(([, element, attributes]) => element === undefined || (ELEMENTS.has(element) && [...attributes!.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].every(([, name = "", double, single]) => {
    const value = double ?? single ?? ""
    if (Object.hasOwn(SPACES, name)) return value === SPACES[name]
    return name === "href" || name === "xlink:href" ? value.startsWith("#") : ATTRIBUTES.has(name) && !/\\|\/\/|url\((?!["']?#)/i.test(value)
  })))
}

/** The logo, or why it cannot be used. */
export function readLogo(name: string, bytes: Uint8Array | null): ResolvedFactory["brand"]["logo"] | string {
  if (!bytes) return "There is no such file next to the settings that name it."
  if (bytes.length > 256 * 1024) return "It has more than 256 KB. Use a smaller picture."
  const png = Buffer.from(bytes.subarray(0, 8)).toString("hex") === "89504e470d0a1a0a", text = png ? "" : textOf(bytes)?.replace(/^\ufeff/, "") ?? ""
  if (name.endsWith(".png") ? !png : !/<svg[\s>]/i.test(text)) return "It is not the kind of picture that its name says."
  if (!png && !isPlain(text)) return "It holds more than a plain drawing, such as a program, a style sheet or something from elsewhere. Export it again as a plain .svg, or use a .png."
  return { type: png ? "image/png" : "image/svg+xml", base64: Buffer.from(bytes).toString("base64") }
}
