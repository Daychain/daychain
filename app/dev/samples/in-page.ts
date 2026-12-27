// Runs in a page and finds what an eye misses: text and marks with too little contrast, words that are cut off, things that stick
// out, and what is too small to hit or has no name. dev/look.ts puts it into the page.

import type { Found } from "../found"

type Colour = [r: number, g: number, b: number, a: number]

const pixel = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!
const known = new Map<string, Colour>()
/** Any colour that a style file can write, also oklch, as the numbers that reach the screen. */
function colour(text: string): Colour {
  const had = known.get(text)
  if (had) return had
  pixel.clearRect(0, 0, 1, 1)
  pixel.fillStyle = text
  pixel.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data
  const got: Colour = [r!, g!, b!, a! / 255]
  known.set(text, got)
  return got
}
const over = (top: Colour, below: Colour): Colour => [0, 1, 2].map((i) => top[i]! * top[3] + below[i]! * (1 - top[3])).concat(1) as Colour
const light = (c: Colour) => {
  const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const ratio = (a: Colour, b: Colour) => {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y)
  return (high! + 0.05) / (low! + 0.05)
}
/** The ground that an element stands on, through everything that is transparent. */
function ground(element: Element | null): Colour {
  const layers: Colour[] = []
  for (let at = element; at; at = at.parentElement) {
    const own = colour(getComputedStyle(at).backgroundColor)
    if (own[3]) layers.push(own)
    if (own[3] === 1) break
  }
  return layers.reverse().reduce((below, layer) => over(layer, below), [255, 255, 255, 1] as Colour)
}
function shown(element: Element): DOMRect | null {
  const box = element.getBoundingClientRect()
  if (box.width < 1 || box.height < 1 || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null
  const clip = element.closest(".sr-only")
  return clip ? null : box
}
const name = (element: Element): string => {
  const parts: string[] = []
  for (let at: Element | null = element; at && parts.length < 3; at = at.parentElement) parts.unshift([at.tagName.toLowerCase(), ...at.classList].join("."))
  return parts.join(" > ")
}
const words = (element: Element) => `"${(element.getAttribute("aria-label") || element.textContent || "").trim().slice(0, 40)}"`
/** What cannot be pressed now may be weak. */
const isOff = (element: Element) => !!element.closest(':disabled, [aria-disabled="true"]')

function lookAt(strong: boolean): Found {
  const found: Found = { low: [], cut: [], out: [], small: [], texts: 0 }
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const element = texts.currentNode.parentElement!
    if (!texts.currentNode.textContent!.trim() || !shown(element)) continue
    found.texts++
    const style = getComputedStyle(element)
    const behind = ground(element)
    const got = ratio(over(colour(style.color), behind), behind)
    if (!isOff(element) && got < (strong ? 7 : 4.5)) found.low.push(`${got.toFixed(2)} ${words(element)} ${name(element)}`)
  }
  for (const mark of document.querySelectorAll(".mark, .icon, .face-skin, .face-eyes, .choice-dot, .switch > span")) {
    if (!shown(mark) || isOff(mark)) continue
    const style = getComputedStyle(mark)
    const eyes = mark.matches(".face-eyes")
    const inSvg = mark.closest("svg")
    // The eyes stand on the face, everything else on what is behind it.
    const skin = eyes ? getComputedStyle(mark.parentElement!.querySelector(".face-skin")!).fill : "none"
    const behind = eyes && skin !== "none" ? colour(skin) : ground(inSvg ? inSvg.parentElement : mark.parentElement)
    const own = mark.matches(".face-skin") ? (style.fill === "none" ? style.stroke : style.fill) : eyes ? style.fill : inSvg ? style.color : style.backgroundColor === "rgba(0, 0, 0, 0)" ? style.borderTopColor : style.backgroundColor
    const got = ratio(over(colour(own), behind), behind)
    // A face is a surface, as docs/product.md sets its lightness: it carries no state, and the name says who it is.
    if (got < (mark.matches(".face-skin") && style.fill !== "none" ? 1.4 : 3)) found.low.push(`${got.toFixed(2)} a mark ${name(mark)}`)
  }
  for (const element of document.querySelectorAll<HTMLElement>("body *")) {
    const box = shown(element)
    if (!box || element.closest("svg")) continue
    const style = getComputedStyle(element)
    if (element.scrollWidth > element.clientWidth + 1 && ["hidden", "clip"].includes(style.overflowX) && style.textOverflow !== "ellipsis" && !element.matches("body, textarea, .skeleton-pictures")) found.cut.push(`${element.scrollWidth - element.clientWidth} ${words(element)} ${name(element)}`)
    if ((box.right > innerWidth + 1 || box.left < -1) && !element.closest(".pictures, .skeleton-pictures, [data-may-scroll]")) found.out.push(`${Math.round(box.right - innerWidth)} ${words(element)} ${name(element)}`)
  }
  const least = document.documentElement.dataset.view === "phone" ? 40 : 24
  for (const element of document.querySelectorAll("button, a[href], input:not([hidden]), [role=switch]")) {
    const box = shown(element)
    if (!box) continue
    if (!words(element).replaceAll('"', "") && !element.matches("input")) found.small.push(`no name ${name(element)}`)
    // Some have more to press than there is to see.
    const more = getComputedStyle(element, "::after")
    const height = Math.max(box.height, more.position === "absolute" ? parseFloat(more.height) || 0 : 0)
    if (Math.min(box.width, height) < least - 0.5 && !element.matches(".text-button")) found.small.push(`${Math.round(box.width)}x${Math.round(height)} ${words(element)} ${name(element)}`)
  }
  return found
}

Object.assign(window, { lookAt })
