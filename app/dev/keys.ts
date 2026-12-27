// Goes through the page of samples with the keyboard alone, in a real browser. The tests of the components cannot say this: what
// is hidden takes no focus in a browser, and does in them.
//
//   PLAYWRIGHT=<folder of an installed playwright> bun dev/keys.ts

import { openBrowser, serveSamples } from "./browser"

/** Whether what has the focus shows it, by an outline or by an edge of two pixels, on itself or on the field around it. */
const RING = `(() => {
  const at = document.activeElement
  if (!at || at === document.body) return null
  const box = at.getBoundingClientRect()
  const shows = (each) => { const style = each && getComputedStyle(each); return !!style && ((style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2) || /0px 2px/.test(style.boxShadow)) }
  return { ring: shows(at) || shows(at.closest(".writing")), inside: box.bottom > 0 && box.top < innerHeight }
})()`

const samples = await serveSamples()
const said: string[] = []
let failed = 0
const holds = (what: string, good: boolean, got: unknown = "") => {
  failed += good ? 0 : 1
  console.log(good ? `ok    ${what}` : `FAILS ${what}: ${JSON.stringify(got)}`)
}
let browser: any = null
try {
  browser = await openBrowser()
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark", reducedMotion: "reduce" })).newPage()
  page.setDefaultTimeout(10_000)
  page.on("pageerror", (error: Error) => said.push(error.message))
  await page.goto(samples.address)
  const now = () => page.evaluate("(document.activeElement?.getAttribute('aria-label') || document.activeElement?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 60)")
  // Every stop of the Tab key has a ring that can be seen, and is in the window.
  let stops = 0
  const hidden: string[] = []
  for (; stops < 90; stops++) {
    await page.keyboard.press("Tab")
    const at = (await page.evaluate(RING)) as { ring: boolean; inside: boolean } | null
    if (!at) break
    if (!at.ring || !at.inside) hidden.push(await now())
  }
  holds(`the Tab key stops at ${stops} things, each with a ring and in view`, stops > 40 && !hidden.length, hidden)
  // The rows
  await page.locator(".rows .row").first().focus()
  await page.keyboard.press("ArrowDown")
  holds("arrow down goes to the next row", /^A longer name/.test(await now()), await now())
  // The menu
  await page.getByRole("button", { name: "What to do with it" }).focus()
  await page.keyboard.press("Enter")
  await page.waitForTimeout(80)
  holds("Enter opens the menu at the entry that is chosen", /^Newest first/.test(await now()), await now())
  await page.keyboard.press("Home")
  holds("Home goes to the first", /^Open beside this/.test(await now()), await now())
  await page.keyboard.press("b")
  holds("a letter goes to the entry that begins so", /^By name/.test(await now()), await now())
  await page.keyboard.press("Escape")
  await page.waitForTimeout(60)
  holds("Escape closes it and goes back", (await page.locator(".menu").count()) === 0 && (await now()) === "What to do with it", await now())
  // Choices
  await page.getByRole("radio", { name: /Half the price/ }).focus()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  holds("arrows choose, and the field for something else shows", (await page.getByLabel("Your answer").count()) === 1)
  // The point
  await page.getByRole("button", { name: /The old time is free/ }).focus()
  await page.keyboard.press("Enter")
  holds("Enter opens the proof of a point", (await page.locator(".point-proof").count()) === 2)
  // Writing
  const field = page.locator(".writing textarea")
  await field.nth(0).focus()
  await page.keyboard.type("Ask @m")
  await page.waitForTimeout(80)
  holds("an @ offers who is meant", (await page.getByRole("option").count()) === 1, await page.getByRole("option").allInnerTexts())
  await page.keyboard.press("Enter")
  holds("Enter writes the name", (await field.nth(0).inputValue()) === "Ask @Mara ", await field.nth(0).inputValue())
  const height = () => field.nth(0).evaluate((e: any) => e.clientHeight)
  const one = await height()
  for (let i = 0; i < 12; i++) await page.keyboard.press("Shift+Enter")
  const tall = await height()
  holds(`the field grows (${one} to ${tall}) and stops at eight lines`, tall > one * 6 && tall <= 172, tall)
  await field.nth(2).focus()
  await page.keyboard.press("Enter")
  holds("a key is held back", (await page.getByRole("alert").filter({ hasText: "looks like a key" }).count()) === 1)
  // Windows
  await page.getByRole("button", { name: "A question of the system" }).focus()
  await page.keyboard.press("Enter")
  await page.waitForTimeout(80)
  holds("the question of the system has the focus on what changes nothing", (await now()) === "Not now", await now())
  await page.keyboard.press("Shift+Tab")
  holds("Tab stays inside", (await now()) === "Yes, put it live", await now())
  await page.keyboard.press("Escape")
  await page.waitForTimeout(60)
  holds("Escape closes it and goes back", (await now()) === "A question of the system", await now())
  await page.getByRole("button", { name: "A sheet at the side" }).focus()
  await page.keyboard.press("Enter")
  await page.waitForTimeout(80)
  holds("a sheet with nothing to press has the focus itself", await page.evaluate("document.activeElement.getAttribute('role') === 'dialog'"), await now())
  await page.keyboard.press("Shift+Tab")
  holds("Shift and Tab stay inside it", (await now()) === "Close", await now())
  holds("the page reports no error", !said.length, said)
} finally {
  await browser?.close()
  samples.stop()
}
process.exit(failed ? 1 : 0)
