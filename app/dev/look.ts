// Takes pictures of pages in every look and size, and says what an eye misses on them: too little contrast, cut words, what sticks out,
// and what is too small to hit.
//
//   PLAYWRIGHT=<folder of an installed playwright> bun dev/look.ts <folder for the pictures> [address ...]
//
// Without an address it shows the page of samples (dev/samples), which it builds for itself. An address is a page of a running app;
// TOKEN signs in there. WHICH=dark-1440,phone takes only the pictures whose names begin so. Everything started here is stopped here.

import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { openBrowser, serveSamples } from "./browser"
import type { Found } from "./found"

const [folder, ...given] = process.argv.slice(2)
if (!folder) throw new Error("Name the folder for the pictures.")
const pictures = resolve(folder)
mkdirSync(pictures, { recursive: true })

type Shot = { name: string; size: [width: number, height: number]; dark: boolean; look?: Record<string, string>; show?: string }
const SIZES: Record<string, [number, number]> = { "1440": [1440, 900], "900": [900, 700], phone: [390, 844], "3440": [3440, 1400] }
const SHOTS: Shot[] = [
  ...["1440", "900", "phone", "3440"].flatMap((size) => [true, false].map((dark) => ({ name: `${size}-${dark ? "dark" : "light"}`, size: SIZES[size]!, dark }))),
  ...["1440", "phone"].flatMap((size) => [
    ...[true, false].map((dark) => ({ name: `${size}-strong-${dark ? "dark" : "light"}`, size: SIZES[size]!, dark, look: { theme: "contrast" } })),
    { name: `${size}-double`, size: SIZES[size]!, dark: true, look: { text: "double", hints: "on" } },
  ]),
  { name: "1440-close", size: SIZES["1440"]!, dark: false, look: { density: "close", hints: "on" } },
]
/** What lies over the page of samples, which shows one thing at a time. */
const OVER: Shot[] = ["menu", "tip", "window", "side", "system", "weaker"].flatMap((show) =>
  ["1440", "phone"].flatMap((size) => [true, false].map((dark) => ({ name: `${size}-${show}-${dark ? "dark" : "light"}`, size: SIZES[size]!, dark, show }))),
)
const which = process.env.WHICH?.split(",")

const samples = given.length ? null : await serveSamples()
let browser: any = null
const all: Record<Exclude<keyof Found, "texts">, Map<string, string[]>> = { low: new Map(), cut: new Map(), out: new Map(), small: new Map() }
const said = new Set<string>()
let texts = 0

try {
  const inPage = await Bun.build({ entrypoints: [join(import.meta.dir, "samples/in-page.ts")], format: "iife" })
  const script = await inPage.outputs[0]!.text()
  browser = await openBrowser()
  const shots = (given.length ? SHOTS : [...SHOTS, ...OVER]).filter((shot) => !which || which.some((start) => shot.name.startsWith(start)))
  for (const [i, address] of (given.length ? given : [""]).entries())
    for (const { name, size: [width, height], dark, look = {}, show } of shots) {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: dark ? "dark" : "light", reducedMotion: "reduce", hasTouch: width < 500, deviceScaleFactor: width > 2000 ? 1 : 2 })
      const page = await context.newPage()
      page.setDefaultTimeout(15_000)
      const label = given.length ? `${i + 1}-${name}` : name
      page.on("console", (message: any) => message.type() === "error" && !/not-there\.png|404/.test(message.text()) && said.add(`${label}: ${message.text()}`))
      page.on("pageerror", (error: Error) => said.add(`${label}: ${error.message}`))
      await context.addInitScript(
        (kept: Record<string, string>) => Object.entries(kept).forEach(([key, value]) => (globalThis as any).localStorage.setItem(`daychain.${key}`, value)),
        { ...look, ...(process.env.TOKEN ? { token: process.env.TOKEN } : {}) },
      )
      await page.goto(address || `${samples!.address}${show ? `?show=${show}` : ""}`)
      await page.evaluate("document.fonts.ready.then(() => undefined)")
      await page.waitForTimeout(given.length ? 900 : 400)
      await page.screenshot({ path: join(pictures, `${label}.png`), fullPage: !show && !given.length })
      await page.evaluate(script)
      const found = (await page.evaluate(`lookAt(${look.theme === "contrast"})`)) as Found
      texts += found.texts
      for (const kind of Object.keys(all) as (keyof typeof all)[]) for (const each of found[kind]) all[kind].set(each, [...(all[kind].get(each) ?? []), label])
      await context.close()
    }
} finally {
  await browser?.close()
  samples?.stop()
}

console.log(`${texts} pieces of text looked at. Pictures in ${pictures}`)
console.log(said.size ? `The page said:\n  ${[...said].join("\n  ")}` : "The pages reported no error.")
const TITLES = { low: "Too little contrast", cut: "Cut off without dots", out: "Sticks out of the window", small: "Too small to hit, or without a name" }
for (const [kind, title] of Object.entries(TITLES) as [keyof typeof all, string][]) {
  console.log(`\n${title}: ${all[kind].size}`)
  for (const [each, where] of [...all[kind]].slice(0, 40)) console.log(`  ${each}  [${where.slice(0, 5).join(" ")}${where.length > 5 ? ` and ${where.length - 5} more` : ""}]`)
}
process.exit(said.size || Object.values(all).some((each) => each.size) ? 1 : 0)
