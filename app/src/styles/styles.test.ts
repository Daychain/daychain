// The style files hold no sizes and no colours of their own: all of them come from tokens.css, so a theme, a text size or
// the space between rows can change in one place.

import { describe, expect, it } from "vitest"
import { HUES } from "../identity"

const files = Object.entries(import.meta.glob<string>("./*.css", { query: "?raw", import: "default", eager: true })).map(([file, text]) => [file.slice(2), text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "))] as const)
const tokens = files.find(([file]) => file === "tokens.css")![1]
const others = files.filter(([file]) => file !== "tokens.css")
const found = (pattern: RegExp, allowed: (match: string, line: string) => boolean = () => false) =>
  others.flatMap(([file, text]) => text.split("\n").flatMap((line, i) => [...line.matchAll(pattern)].filter(([match]) => !allowed(match, line)).map(([match]) => `${file}:${i + 1} ${match}`)))

describe("the style files", () => {
  it("are all here", () => expect(files.length).toBeGreaterThan(6))

  it("close every bracket: one left open swallows every file after it, and nothing says so", () => {
    expect(files.filter(([, text]) => text.split("{").length !== text.split("}").length).map(([file]) => file)).toEqual([])
  })

  it("have no size in pixels but hairlines, so everything grows with the text", () => {
    // 9999px is a pill: as round as it can be at any size.
    expect(found(/-?\d*\.?\d+px/g, (match) => ["1px", "-1px", "2px", "-2px"].includes(match))).toEqual([])
    expect([...tokens.matchAll(/^\s*--(?:t|l|s|r)-[\w-]+:\s*([^;]+);/gm)].filter(([, value]) => !/^[\d.]+rem$|^9999px$/.test(value!)).map(([line]) => line.trim())).toEqual([])
  })

  it("have no colour of their own", () => {
    expect(found(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|light-dark)\(/gi)).toEqual([])
  })

  it("use only tokens that exist", () => {
    const known = new Set([...files.flatMap(([, text]) => [...text.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name))])
    // Set by the components, for one element.
    for (const name of ["--rail-w", "--tile-hue", "--role-ch", "--id-ch", "--name-ch", "--no-ch"]) known.add(name)
    expect(files.flatMap(([file, text]) => [...text.matchAll(/var\((--[\w-]+)/g)].filter(([, name]) => !known.has(name)).map(([, name]) => `${file} ${name}`))).toEqual([])
  })

  it("give every colour a light and a dark value, and the strongest contrast its own", () => {
    const strong = tokens.slice(tokens.indexOf('[data-contrast="more"]'))
    for (const name of ["--text", "--text-quiet", "--hairline", "--canvas", "--panel", "--ring", "--state-stuck", "--state-away"]) {
      expect(tokens, name).toMatch(new RegExp(`${name}: `))
      expect(strong.slice(0, strong.indexOf("}")), name).toContain(`${name}: light-dark(`)
    }
  })

  it("stand still for who asked for less motion, by the system or in the settings", () => {
    const all = files.map(([, text]) => text).join("\n")
    expect(all).toContain(':root[data-motion="less"]')
    expect(all).toContain("prefers-reduced-motion: reduce")
  })
})

// ── Contrast ─────────────────────────────────────────────────────────────────

const value = (name: string, from: string): string => new RegExp(`${name}: ([^;]+);`).exec(from)?.[1] ?? ""
const side = (name: string, dark: boolean, strong: boolean): string => {
  const block = tokens.slice(tokens.indexOf('[data-contrast="more"]'))
  const own = strong ? value(name, block.slice(0, block.indexOf("}"))) : ""
  const text = own || value(name, tokens)
  const link = /^var\((--[\w-]+)\)$/.exec(text)?.[1]
  if (link) return side(link, dark, strong)
  const pair = /light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)/i.exec(text)
  return pair ? pair[dark ? 2 : 1]! : text
}
const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const ratio = (a: string, b: string) => {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x)
  return (high! + 0.05) / (low! + 0.05)
}

describe("contrast", () => {
  const words = ["--text", "--text-subtle", "--text-meta", "--text-quiet"]
  const marks = ["--state-working", "--state-waiting", "--state-stuck", "--state-wrong", "--state-done", "--state-away", "--edge-on"]
  for (const dark of [true, false])
    for (const strong of [false, true])
      it(`${dark ? "dark" : "light"}${strong ? ", the strongest" : ""}: words can be read and marks can be seen on every ground`, () => {
        for (const ground of ["--panel", "--canvas", "--subtle", "--popover"]) {
          const behind = side(ground, dark, strong)
          for (const name of words) expect(ratio(side(name, dark, strong), behind), `${name} on ${ground}`).toBeGreaterThanOrEqual(strong ? 7 : 4.5)
          for (const name of marks) if (name !== "--edge-on" || ground === "--panel") expect(ratio(side(name, dark, strong), behind), `${name} on ${ground}`).toBeGreaterThanOrEqual(strong ? 4.5 : name === "--edge-on" ? 2 : 3)
        }
      })
})

describe("buttons and faces", () => {
  const linear = (at: number) => Math.min(1, Math.max(0, at))
  /** How light a colour in oklch is, as `light` says it for one in hex. */
  const lightOf = (oklch: string, hue: number) => {
    const [l, c] = /oklch\(([\d.]+) ([\d.]+)/.exec(oklch)!.slice(1).map(Number)
    const [a, b] = [c! * Math.cos((hue * Math.PI) / 180), c! * Math.sin((hue * Math.PI) / 180)]
    const [x, y, z] = [l! + 0.3963377774 * a + 0.2158037573 * b, l! - 0.1055613458 * a - 0.0638541728 * b, l! - 0.0894841775 * a - 1.291485548 * b].map((each) => each ** 3)
    return 0.2126 * linear(4.0767416621 * x! - 3.3077115913 * y! + 0.2309699292 * z!) + 0.7152 * linear(-1.2684380046 * x! + 2.6097574011 * y! - 0.3413193965 * z!) + 0.0722 * linear(-0.0041960863 * x! - 0.7034186147 * y! + 1.707614701 * z!)
  }
  const apart = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

  for (const dark of [true, false])
    for (const strong of [false, true]) {
      const name = `${dark ? "dark" : "light"}${strong ? ", the strongest" : ""}`
      it(`${name}: what stands on a button can be read`, () => {
        for (const [word, ground] of [["--on-solid", "--solid"], ["--on-solid", "--solid-hover"], ["--on-accent", "--accent"], ["--on-accent", "--accent-hover"], ["--text", "--hover"], ["--text", "--selected"], ["--text-quiet", "--panel"]] as const)
          expect(ratio(side(word, dark, strong), side(ground, dark, strong)), `${word} on ${ground}`).toBeGreaterThanOrEqual(strong ? 7 : 4.5)
      })

      it(`${name}: the eyes of every face can be seen, and the edge of an outside agent`, () => {
        const faces = [...tokens.matchAll(/([^{}]*\.face) \{([^{}]*)\}/g)].map(([, where, rules]) => ({ strong: where!.includes("contrast"), rules: rules! }))
        const of = (part: string): string => {
          const found = (strong && value(part, faces.find((each) => each.strong)!.rules)) || value(part, faces.find((each) => !each.strong)!.rules)
          const link = /^var\((--face-[\w-]+)\)$/.exec(found)?.[1]
          if (link) return of(link)
          const [light, deep] = found.replace(/^light-dark\(/, "").replace(/, var\(--tile-hue, 95\)|var\(--tile-hue, 95\)/g, "h").split(/, (?=oklch|#)/)
          return dark ? deep! : light!
        }
        const how = (colour: string, hue: number) => (colour.startsWith("#") ? light(colour.slice(0, 7)) : lightOf(colour, hue))
        for (const hue of HUES) {
          expect(apart(how(of("--face-ink"), hue), how(of("--face-skin"), hue)), `eyes, hue ${hue}`).toBeGreaterThanOrEqual(4.5)
          for (const ground of ["--panel", "--canvas"]) expect(apart(how(of("--face-edge"), hue), light(side(ground, dark, strong))), `edge on ${ground}, hue ${hue}`).toBeGreaterThanOrEqual(strong ? 4.5 : 3)
        }
      })
    }
})

// ── What must never be cut or run off ────────────────────────────────────────

describe("long names and large text", () => {
  const css = (selector: string, from = others.map(([, text]) => text).join("\n")) =>
    [...from.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, names]) => names!.split(",").some((name) => name.trim() === selector)).map(([, , rules]) => rules!).join("\n")

  it("let an answer to a question be as long as it is", () => {
    expect(css(".choice > button")).toMatch(/min-height:/)
    expect(css(".choice > button")).not.toMatch(/(^|\s)height:/)
    expect(css(".choice-title")).toContain("overflow-wrap: anywhere")
    // Also on a phone, where a button is as high as a thumb through its token. A height for all buttons there would stand above this.
    const phone = others.map(([, text]) => text).join("\n").split(':root[data-view="phone"] {').slice(1).map((rest) => rest.split("\n}")[0]!).join("\n")
    expect(phone).toContain(".menu-item")
    expect(css(".button", phone)).not.toMatch(/\bheight:/)
  })

  it("draw no ring around a whole view, which only the app itself gives the focus", () => expect(css(".column-body:focus-visible")).toContain("outline: none"))

  it("never print the numbers of a group over its name", () => {
    const base = files.find(([file]) => file === "base.css")![1]
    const rules = css(".group-header", base)
    expect(rules).toContain("flex-wrap: wrap")
    expect(rules).not.toMatch(/(^|\s)height:/)
    expect(css(".group-toggle", base)).toContain("flex: 1 1 auto")
  })

  it("never push away the button to send or the time of a message", () => {
    expect(css(".writing-send")).toContain("flex: none")
    expect(css(".writing-reader")).toContain("min-width: 0")
    // The name, the time and the work it is about go on to a second line before one of them is cut.
    expect(css(".talk-said header")).toContain("flex-wrap: wrap")
  })

  it("give a finger 44 pixels, on a phone and on a tablet, whatever the space between rows", () => {
    const coarse = tokens.slice(tokens.indexOf("(pointer: coarse)"))
    for (const part of [coarse, tokens.slice(tokens.indexOf('[data-view="phone"]'))]) {
      expect(part).toMatch(/--control: max\([\d.]+rem, min\(2\.75rem, 44px\)\)/)
      expect(part).toMatch(/--touch: max\([\d.]+rem, min\(2\.75rem, 44px\)\)/)
    }
    // It stands after the densities, which are as specific.
    expect(tokens.indexOf("(pointer: coarse)")).toBeGreaterThan(tokens.indexOf('[data-density="roomy"]'))
  })
})
