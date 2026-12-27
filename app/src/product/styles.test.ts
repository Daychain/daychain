// The same rules as src/styles/styles.test.ts has for the files beside it: sizes and colours come from tokens.css.

import { describe, expect, it } from "vitest"

const read = (all: Record<string, string>): string => Object.values(all).join("\n").replace(/\/\*[\s\S]*?\*\//g, "")
const css = read(import.meta.glob<string>("./styles/*.css", { query: "?raw", import: "default", eager: true }))
const all = read(import.meta.glob<string>("../styles/*.css", { query: "?raw", import: "default", eager: true }))
const code = Object.values(import.meta.glob<string>("./*.tsx", { query: "?raw", import: "default", eager: true })).join("\n")

describe("the styles of these pages", () => {
  it("close every bracket", () => expect(css.split("{").length).toBe(css.split("}").length))
  it("have no size in pixels but hairlines", () => expect([...css.matchAll(/-?\d*\.?\d+px/g)].map(([size]) => size).filter((size) => !["1px", "2px", "-1px", "-2px"].includes(size))).toEqual([]))
  it("have no colour of their own", () => expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|light-dark)\(/i))
  it("use only tokens that exist", () => expect([...css.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name!).filter((name) => !new RegExp(`${name}\\s*:`).test(all))).toEqual([]))
  it("are all in use, and there for what is used", () => {
    const named = new Set([...css.matchAll(/\.(product-[\w-]+)/g)].map(([, name]) => name!))
    const used = new Set([...code.matchAll(/\b(product-[\w-]+)/g)].map(([, name]) => name!))
    expect([...named].filter((name) => !used.has(name))).toEqual([])
    expect([...used].filter((name) => !named.has(name))).toEqual([])
  })
})
