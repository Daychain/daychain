// A real browser for the tester: fresh for every check, able to reach only the
// product, and recorded from start to end. Playwright runs inside this process;
// that works under Bun, so there is no separate browser driver.

import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Browser, type BrowserContext, chromium, type Page, type Request } from "playwright-core"
import type { Computer, Given, Millis } from "../../computer/contract.ts"
import { s } from "../../tools/schema.ts"
import { mostFileBytes } from "../evidence.ts"
import { changesBetween, plain } from "./changes.ts"
import { openGate, ownHosts } from "./gate.ts"
import inPage from "./inside-page.js" with { type: "text" }
import { type Answer, firstLine, type Keep, openServices, type Quote, serviceArgument, type Surface, type Tool, TooLate, within } from "./surface.ts"
import { withoutCallers } from "./trace-file.ts"
import { type BrowserWatch, watchBrowser } from "./watch-browser.ts"

const size = { width: 1000, height: 700 }
const phoneSize = { width: 390, height: 844 }
const actMs = 5_000
const openMs = 20_000
/** How long a page may take to become quiet, and how long when it is still sending a change. */
const calmMs = 3_000
const changeMs = 10_000
/** How long to watch for a change that comes after the picture. */
const afterPictureMs = 2_000
const partLength = 10_000
const mostEntries = 5_000
const mostNotes = 10
/** How often a refused change has to be looked at from outside. Some products refuse something at every click, such as a counter. */
const mostEmptied = 3
/** Said when what was seen may not be how things ended up. */
const captureAgain = "Then capture new proof and record what holds now."

/** Says for each element whether a person can see it. Its text is sent to the page, so it holds the script itself. */
const drawnOnes = new Function("elements", `return elements.map(${inPage}.isDrawn)`) as (elements: unknown[]) => boolean[]

/** `after` says whether the tester had done something on the page, or had only opened it. */
type Entry = { at: number; method: string; url: string; type: string; after: "action" | "opening"; status: number | null; ms: number | null; body: string | null; problem: string | null }

type Log = {
  entries: Entry[]
  record(entry: Entry): void
  /** Something the page itself may not show, for the next answer. */
  tell(text: string): void
  takeNotes(): string[]
  /** The same, for an error of the product. It is also remembered until the end. */
  trouble(text: string): void
  troubles: string[]
}

function createLog(): Log {
  const entries: Entry[] = []
  const notes: string[] = []
  const troubles: string[] = []
  const tell = (text: string) => void (notes.length < mostNotes && notes.push(text))
  return {
    entries,
    record: (entry) => void (entries.length < mostEntries && entries.push(entry)),
    tell,
    takeNotes: () => notes.splice(0),
    trouble(text) {
      tell(text)
      if (troubles.length < mostNotes && !troubles.includes(text)) troubles.push(text)
    },
    troubles,
  }
}

type Visitor = NonNullable<Given["visitors"]>[number]
/** Who uses the pages, each in a browser of their own, and in which zone they live. `now` says what time it is for them when that is not the true time. */
export type Guests = { visitors: Visitor[]; zone?: string; now: (() => Millis) | null }

/** `sees` says whether the tester can see pictures. One that cannot gets the page as text in their place. */
export async function openWeb(computer: Computer, keep: Keep, quote: Quote, sees: boolean, guests: Guests = { visitors: [], now: null }): Promise<Surface> {
  const visitors = guests.visitors.length ? guests.visitors : [null], logs = visitors.map(createLog), several = visitors.length > 1
  /** Of whoever did something last. An address outside the product was tried by their page. */
  let log = logs[0]!
  const folder = await mkdtemp(join(tmpdir(), "daychain-browser-"))
  let lost: string | null = null
  let browser: Browser | null = null
  const lose = (reason: string) => void (lost ??= reason)
  const gate = await openGate(
    computer,
    (method, address) => {
      log.record({ at: Date.now(), method, url: address, type: "refused", after: "opening", status: null, ms: null, body: null, problem: "This address is outside the product." })
      log.tell(`The page tried to reach an address outside the product, which was refused: ${address.slice(0, 200)}`)
    },
    (reason) => {
      lose(reason)
      void browser?.close()
    },
  )
  const proxy = `http://127.0.0.1:${gate.port}`
  let watch: BrowserWatch | null = null
  const cleanUp = async () => {
    watch?.stop()
    gate.close()
    await rm(folder, { recursive: true, force: true })
  }

  try {
    browser = await chromium.launch({
      // The complete browser. The smaller one says in many ways that it is not a person's.
      channel: "chromium",
      chromiumSandbox: true,
      artifactsDir: folder,
      proxy: { server: proxy },
      // Whoever started this process stops it, and cleans up in the right order.
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
      args: [
        // Name lookups and direct packets would go around the proxy.
        "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1", "--webrtc-ip-handling-policy=disable_non_proxied_udp", "--disable-quic",
        // Otherwise a page can ask whether a program is using it, and behave only then.
        "--disable-blink-features=AutomationControlled",
      ],
      env: { PATH: process.env["PATH"] ?? "", HOME: folder, TMPDIR: folder },
    })
    watch = await watchBrowser(`--proxy-server=${proxy}`, folder, lose)
    browser.on("disconnected", () => lose("The tester's browser stopped by itself."))
    const seats: Seat[] = []
    for (const [index, visitor] of visitors.entries()) {
      const own: Keep = several ? (kind, extension, note, ...rest) => keep(kind, extension, `${visitor!.name}: ${note}`, ...rest) : keep
      seats.push(await drive(browser, folder, computer, own, quote, sees, logs[index]!, { lose, lost: () => lost }, visitor, guests))
    }
    return together(seats, visitors.map((visitor) => visitor?.name ?? ""), (index) => void (log = logs[index]!), async () => {
      try { await within(2 * openMs, browser!.close()) } finally { await cleanUp() }
    })
  } catch (error) {
    await browser?.close()
    await cleanUp()
    throw browser === null ? new Error(`The browser could not be started. ${firstLine(error)}`) : error
  }
}

type Loss = { lose(reason: string): void; lost(): string | null }
/** The browser of one visitor. `pictured` says whether the last picture is of this one, because only then its page has to stand still. */
type Seat = Omit<Surface, "unsettled"> & { unsettled(pictured: boolean): Promise<string | null> }

/** Several visitors make one surface: each tool asks who does it. With one of them nothing changes. */
function together(seats: Seat[], names: string[], acts: (index: number) => void, over: () => Promise<void>): Surface {
  const several = seats.length > 1, whose = (index: number, text: string): string => (several ? `${names[index]}: ${text}` : text)
  let last = 0
  /** One step for all of them, so that nothing of the product's lies in between. */
  const clickTogether: Tool = {
    name: "click_together",
    description: "Lets two or three visitors click at the same moment, each on an element of their own page, as when they want the same thing at once. Get each page ready first.",
    acts: true,
    schema: s.object({ clicks: s.list(s.object({ as: s.one(names, "Which visitor does it."), ref: s.text("The ref of an element on that visitor's page as last shown.", 40) }), seats.length, undefined, 2) }),
    async run(args) {
      const clicks = (args["clicks"] as { as: string; ref: string }[]).map(({ as, ref }) => ({ index: names.indexOf(as), ref }))
      if (new Set(clicks.map(({ index }) => index)).size < clicks.length) return { ok: false, text: "Each visitor has one pointer, so name each of them once." }
      acts(clicks[0]!.index)
      const answers = await Promise.all(clicks.map(({ index, ref }) => seats[index]!.tools.find(({ name }) => name === "click")!.run({ ref })))
      return { ok: answers.every(({ ok }) => ok), text: `They clicked at the same moment.\n${answers.map(({ text }, at) => whose(clicks[at]!.index, text)).join("\n")}`, ...(answers.some(({ stuck }) => stuck) ? { stuck: true as const } : {}) }
    },
  }
  return {
    tools: [...(several ? [clickTogether] : []), ...seats[0]!.tools.map((tool, at): Tool => {
      const { properties, required } = tool.schema as { properties: object; required: string[] }
      return !several ? tool : {
        ...tool, schema: { ...tool.schema, properties: { as: s.one(names, "Which visitor does it."), ...properties }, required: ["as", ...required] },
        async run({ as, ...args }) {
          const index = names.indexOf(as as string)
          acts(index)
          if (tool.name === "screenshot") last = index
          const answer = await seats[index]!.tools[at]!.run(args)
          return { ...answer, text: whose(index, answer.text) }
        },
      }
    })],
    broken: () => seats[0]!.broken(),
    troubles: () => seats.flatMap((seat, index) => seat.troubles().map((trouble) => whose(index, trouble))),
    async restarted() { for (const seat of seats) await seat.restarted() },
    async unsettled() {
      for (const [index, seat] of seats.entries()) {
        const why = await seat.unsettled(index === last)
        if (why !== null) return whose(index, why)
      }
      return null
    },
    async passed(ms) { for (const seat of seats) await seat.passed!(ms) },
    async close() {
      const faults: string[] = []
      for (const does of [...seats.map((seat) => () => seat.close()), over]) await does().catch((error: unknown) => faults.push(firstLine(error)))
      if (faults.length > 0) throw new Error(`Some recordings could not be kept. ${faults.join(" ")}`)
    },
  }
}

async function drive(browser: Browser, folder: string, computer: Computer, keep: Keep, quote: Quote, sees: boolean, log: Log, { lose, lost }: Loss, visitor: Visitor | null, { zone, now }: Guests): Promise<Seat> {
  const { entries, tell, trouble, takeNotes, troubles } = log
  const services = openServices(computer)
  const service = serviceArgument(services)
  const origins = services.flatMap(({ port }) => ownHosts.map((host) => new URL(`http://${host}:${port}`).origin))
  const { userAgent } = await (await browser.newBrowserCDPSession()).send("Browser.getVersion")

  const phone = visitor?.on === "phone", viewport = phone ? phoneSize : size
  const context = await browser.newContext({
    viewport, recordVideo: { dir: folder, size: viewport }, acceptDownloads: false, serviceWorkers: "block", ...(zone === undefined ? {} : { timezoneId: zone }),
    ...(phone ? { isMobile: true, hasTouch: true, userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${/Chrome\/(\d+)/.exec(userAgent)?.[1] ?? "140"}.0.0.0 Mobile Safari/537.36` } : { userAgent: userAgent.replace("Headless", "") }),
  })
  context.setDefaultTimeout(actMs)
  if (now !== null) await context.clock.install({ time: now() })
  await context.tracing.start({ screenshots: true, snapshots: true })
  /** Whether the tester has done something since a page was opened. */
  let acted = false
  /** Changes that the product did not take since the browser was last empty, and how often it was emptied after one. */
  let refused = 0
  let emptied = 0
  const waiting = watchNetwork(context, log, origins, () => (acted ? "action" : "opening"), () => void refused++)

  const seen: Page[] = []
  const open: Page[] = []
  const current = () => open.at(-1) ?? null
  context.on("page", (page) => {
    if (open.length > 0) tell("A new tab opened. It is the one shown now.")
    seen.push(page)
    open.push(page)
    page.on("close", () => leave(page))
    page.on("crash", () => lose("The page crashed."))
    page.on("pageerror", (error) => trouble(`The page reported an error: ${firstLine(error)}`))
    page.on("console", (message) => {
      // The browser's own line about a failed request adds nothing to the note about its status.
      if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) trouble(`The page wrote an error to its console: ${firstLine(message.text())}`)
    })
    page.on("dialog", (dialog) => {
      tell(`A dialog asked: ${JSON.stringify(dialog.message().slice(0, 500))}. It was accepted.`)
      dialog.accept().catch(() => {})
    })
  })
  const leave = (page: Page) => {
    if (open.includes(page)) open.splice(open.indexOf(page), 1)
  }
  await context.newPage()

  let shown = ""
  /** When the last action started. */
  let actedAt = 0
  /** Each address as it was last shown. It outlasts the page and the browser, so what comes back or was never kept is told too. */
  const readings = new Map<string, string>()
  /** Whether a picture lacks words that the page holds, and whether the tester was told to its face. */
  let unseen = false
  let faced = false
  /** The page as it was when the last picture was taken, null when it could not be read then, or undefined without a picture. */
  let pictured: string | null | undefined
  let changes = 0
  const blank = () => current() === null || current()!.url() === "about:blank"
  const snapshot = (page: Page | null) => (page?.ariaSnapshot({ mode: "ai", timeout: actMs }) ?? Promise.resolve("")).catch(() => null)
  const reading = async (page: Page | null) => {
    const now = await snapshot(page)
    return now === null ? null : plain(now)
  }
  const pendingChanges = () => waiting().filter((entry) => entry.at >= actedAt && entry.method !== "GET")

  /** Waits until nothing moves any more, then reads the page. */
  async function readPage(): Promise<string> {
    const started = Date.now()
    let before: string | null = null
    for (;;) {
      await Bun.sleep(150)
      const now = await snapshot(current())
      const calm = now !== null && now === before && waiting().length === 0
      if (calm || Date.now() - started > (pendingChanges().length > 0 ? changeMs : calmMs)) return now ?? ""
      before = now
    }
  }

  /** Where a person sees something else than the text says. */
  const differencesOn = async (page: Page) => (await within(actMs, page.evaluate<string[]>(`${inPage}.differences()`)).catch(() => [])).map((line) => `On the screen: ${line.slice(0, 300)}`)

  /** `inside` holds lines that may repeat words of the product, so they go with its data. */
  async function show(ok: boolean, said: string, inside: string[] = [], part = 1): Promise<Answer> {
    const rest = () => (inside.length === 0 ? "" : `\n${quote("details", inside.join("\n"), 2000)}`)
    if (blank()) return { ok, text: `${said}${rest()}\nNothing is open. Use go with the path "/".` }
    shown = await readPage()
    const page = current()
    if (page === null) return { ok, text: `${said}${rest()}\nThe page closed itself. Use go with the path "/".` }
    let title: string
    try {
      title = await within(actMs, page.title())
    } catch (error) {
      if (error instanceof TooLate) return stuck(page, said, rest())
      title = ""
    }
    const differences = await differencesOn(page)
    const address = page.url()
    const before = readings.get(address)
    readings.set(address, shown)
    const parts = split(shown || "(the page is empty)")
    const chosen = Math.min(part, parts.length)
    const text = [
      `Address: ${address.slice(0, 500)}`,
      `Title: ${title.slice(0, 300)}`,
      ...inside,
      ...takeNotes().map((note) => `Note: ${note}`),
      ...waiting().slice(0, 3).map((entry) => `Note: The page is still waiting for the answer to ${entry.method} ${pathOf(entry.url)}`),
      ...differences,
      ...(before === undefined ? [] : ["Since this address was last shown:", ...changesBetween(before, shown).map((line) => `  ${line}`)]),
      "",
      parts[chosen - 1],
    ].join("\n")
    const which = parts.length === 1 ? "" : ` This is part ${chosen} of ${parts.length}. Use look with a part to see another.`
    return { ok, text: `${said}${which}\n${quote("page", text, 2 * partLength)}` }
  }

  /** A page that no longer answers cannot be used, so it is closed. That it happened is a finding. */
  async function stuck(page: Page, said: string, rest: string): Promise<Answer> {
    lose("The page stopped responding.")
    trouble("The page stopped responding.")
    leave(page)
    await within(actMs, page.close()).catch(() => {})
    return { ok: false, stuck: true, text: `${said}${rest}\nThe page stopped responding, as when a tab freezes, and was closed. This check can no longer end in a pass. You can still use go to see more.` }
  }

  /** Does one thing to one element, and shows what came of it. */
  async function act(args: Record<string, unknown>, verb: string, does: (page: Page, ref: string) => Promise<unknown>): Promise<Answer> {
    const page = current()
    if (page === null || blank()) return show(false, "There is no page.")
    const ref = args["ref"] as string
    const what = elementNamed(shown, ref)
    if (what === null) return show(false, `There is no element ${JSON.stringify(ref.slice(0, 40))} on the page any more. Choose one from the page below.`)
    const element = `Element ${ref}: ${what}`
    actedAt = Date.now()
    acted = true
    try {
      await does(page, `aria-ref=${ref}`)
      return await show(true, `${verb} ${ref}.`, [element])
    } catch (error) {
      const covered = error instanceof Error && error.message.includes("intercepts pointer events")
      return show(false, `This did not work on ${ref}.`, [element, `Reason: ${covered ? "Something else covers it." : firstLine(error)}`])
    }
  }

  async function closePages(): Promise<void> {
    for (const page of [...open]) {
      leave(page)
      await within(actMs, page.close()).catch(() => {})
    }
    shown = ""
    pictured = undefined
    acted = false
  }

  const ref = s.text('The ref of an element on the page as last shown, for example "e12".', 40)
  const tools: Tool[] = [
    {
      name: "go",
      description: "Opens a path of the product, like typing it in the address bar. Going to the path that is open already loads it again.",
      acts: true,
      opens: true,
      schema: s.object({ path: s.text('Starts with "/".', 4000), ...service.schema }, ["path"]),
      async run(args) {
        const path = args["path"] as string
        const base = `http://localhost:${service.pick(args).port}`
        const url = URL.parse(path, base)
        if (!path.startsWith("/") || url === null || url.origin !== URL.parse(base)!.origin) return show(false, 'The path must start with "/" and stay inside the product.')
        const page = current() ?? (await context.newPage())
        actedAt = Date.now()
        acted = false
        try {
          const same = url.hash !== "" && page.url().split("#")[0] === url.href.split("#")[0]
          let answer = await page.goto(url.href, { timeout: openMs, waitUntil: "load" })
          // Only the part after # changed, so the browser kept the page.
          if (same) answer = await page.reload({ timeout: openMs })
          const status = answer?.status() ?? 200
          return await show(status < 400, status < 400 ? `Opened ${path}` : `Opened ${path}, and the product answered with an error page (status ${status}).`)
        } catch (error) {
          return show(false, `${path} could not be opened.`, [`Reason: ${firstLine(error)}`])
        }
      },
    },
    {
      name: "look",
      description: "Shows the page as it is now: its texts, fields and buttons, each with a ref to use it by. A long page comes in parts.",
      acts: false,
      schema: s.object({ part: s.whole(1, 1000, "Which part of a long page. The first when left out.") }, []),
      run: (args) => show(true, "This is the page now.", [], Number(args["part"] ?? 1)),
    },
    { name: "click", description: "Clicks an element.", acts: true, schema: s.object({ ref }), run: (args) => act(args, "Clicked", (page, at) => page.locator(at).click()) },
    {
      name: "type",
      description: "Replaces what is in a text field.",
      acts: true,
      schema: s.object({ ref, text: s.text(undefined, 10_000, 0), enter: s.flag("Press Enter afterwards.") }, ["ref", "text"]),
      run: (args) =>
        act(args, "Typed into", async (page, at) => {
          await page.locator(at).fill(args["text"] as string)
          if (args["enter"] === true) await page.locator(at).press("Enter")
        }),
    },
    {
      name: "select",
      description: "Chooses an option from a drop-down list.",
      acts: true,
      schema: s.object({ ref, option: s.text("The text of the option.", 500) }),
      run: (args) => act(args, "Chose in", (page, at) => page.locator(at).selectOption({ label: args["option"] as string })),
    },
    {
      name: "press",
      description: "Presses a key or a combination while an element has the focus.",
      acts: true,
      schema: s.object({ ref, key: s.text('For example "Enter", "Escape", "ArrowDown" or "Shift+Tab".', 40) }),
      run: (args) => act(args, `Pressed ${args["key"]} on`, (page, at) => page.locator(at).press(args["key"] as string)),
    },
    {
      name: "wait_for",
      description: "Waits until a person can see a text on the page.",
      acts: false,
      schema: s.object({ text: s.text(undefined, 500), seconds: s.whole(1, 20) }),
      async run(args) {
        const text = args["text"] as string
        const until = Date.now() + Number(args["seconds"]) * 1000
        let there = false
        do {
          const found = current()?.getByText(text)
          const drawn = found === undefined ? [] : await within(actMs, found.evaluateAll(drawnOnes)).catch(() => [])
          if (drawn.includes(true)) return show(true, `${JSON.stringify(text)} is there.`)
          there = drawn.length > 0
          await Bun.sleep(200)
        } while (Date.now() < until)
        return show(false, there ? `${JSON.stringify(text)} is in the page, but a person cannot see it.` : `${JSON.stringify(text)} did not appear within ${args["seconds"]} seconds.`)
      },
    },
    {
      name: "screenshot",
      description: `Takes a picture of the visible part of the page. It is kept as proof${sees ? " and shown to you" : ", and you get the page as text"}.`,
      acts: false,
      schema: s.object({ ref: s.text("Scroll this element into view first.", 40), shows: s.text("What the picture shows, in one line.", 200) }, ["shows"]),
      async run(args) {
        const page = current()
        if (page === null || blank()) return show(false, "There is nothing to take a picture of.")
        try {
          if (args["ref"] !== undefined) {
            if (elementNamed(shown, args["ref"] as string) === null) return await show(false, "That element is not on the page any more. Choose one from the page below.")
            await page.locator(`aria-ref=${args["ref"]}`).scrollIntoViewIfNeeded()
          }
          const before = await reading(page)
          const image = await page.screenshot({ type: "png", timeout: 2 * actMs })
          const differences = await differencesOn(page)
          const lacks = differences.flatMap((line) => /^On the screen: ("(?:[^"\\]|\\.)*") is not visible to a person \([^)]*\)\.$/.exec(line)?.[1] ?? []).map((text) => JSON.parse(text) as string)
          await keep("screenshot", "png", args["shows"] as string, image, true, false, lacks)
          pictured = before
          unseen ||= lacks.length > 0
          const told = differences.length === 0 ? "" : `\n${quote("details", differences.join("\n"), 5000)}`
          return sees ? { ok: true, text: `The picture is kept.${told}`, image } : await show(true, "The picture is kept for people to look at. This is the page as text.")
        } catch (error) {
          return show(false, "The picture could not be taken.", [`Reason: ${firstLine(error)}`])
        }
      },
    },
    {
      name: "new_browser",
      description: "Closes the page and goes on in a browser that was never here: nothing remembered, nobody signed in. It shows what the product itself has kept, as somebody else would find it. What belongs to one visitor, such as a sign-in or a basket, is gone in it.",
      acts: true,
      prepares: true,
      schema: s.object({}),
      async run() {
        await closePages()
        await context.clearCookies()
        const browserOf = await context.newCDPSession(await context.newPage())
        for (const origin of origins) await browserOf.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" })
        await browserOf.send("Network.clearBrowserCache")
        await browserOf.detach()
        if (refused > 0) emptied++
        refused = 0
        return { ok: true, text: "This browser was never here before. Open the product with go." }
      },
    },
    {
      name: "come_back",
      description: "Closes the browser and opens the same one again, as when somebody comes back later. What a browser keeps is still there, such as a sign-in that lasts, and what holds only while it is open is gone.",
      acts: true,
      prepares: true,
      schema: s.object({}),
      async run() {
        await closePages()
        for (const { name, domain, path, expires } of await context.cookies()) if (expires < 0) await context.clearCookies({ name, domain, path })
        return { ok: true, text: "The browser was closed and is open again. Open the product with go." }
      },
    },
  ]

  return {
    tools,
    broken: lost,
    troubles: () => troubles,
    restarted: closePages,
    async unsettled(last) {
      if (refused > 0 && emptied < mostEmptied) return `A change was refused or got no answer, as a note with that step says. What the page shows may be remembered by this browser alone, also after it is loaded again. Use new_browser, open the product again and look how it is there. ${captureAgain}`
      const until = Date.now() + changeMs
      while (pendingChanges().length > 0 && Date.now() < until) await Bun.sleep(200)
      if (pendingChanges().length > 0) return `The page is still waiting for the product to answer a change. Look at how it ends. ${captureAgain}`
      if (unseen && !faced) {
        faced = true
        return "Some words of the page are not to be seen in your pictures. The answers to screenshot name them. A person has only the picture. Look at your pictures again, one by one: when the behaviour needs somebody to read those words, it does not hold. When it holds without them, for example because they are meant for screen readers only, record the same verdict again."
      }
      if (!last || pictured === undefined) return null
      await Bun.sleep(afterPictureMs)
      if ((await reading(current())) === pictured) return null
      // Some pages never stand still, for example because they show a clock.
      if (++changes <= 2) return `The page has changed since your picture. Look at it again. ${captureAgain}`
      trouble("The page kept changing by itself.")
      return null
    },
    async passed(ms) {
      if (now === null) return
      await context.clock.fastForward(ms)
      await context.clock.setSystemTime(now())
      // The browser itself counts the life of a cookie in true time, so what went by is taken off it.
      const present = Date.now() / 1000
      for (const cookie of await context.cookies()) {
        const { name, domain, path, expires } = cookie, left = expires - ms / 1000
        if (expires < 0) continue
        await context.clearCookies({ name, domain, path })
        if (left > present) await context.addCookies([{ ...cookie, expires: left }])
      }
    },
    async close() {
      const trace = join(folder, `trace-${visitor?.name.replace(/\W/g, "") ?? ""}-${Date.now()}.zip`)
      const faults: string[] = []
      // Each recording is kept on its own, so that losing one does not lose the others.
      const attempt = (name: string, does: () => Promise<unknown>) => within(2 * openMs, does()).catch((error: unknown) => faults.push(`${name}: ${firstLine(error)}`))
      await attempt("trace", async () => {
        await context.tracing.stop({ path: trace })
        if ((await stat(trace)).size > mostFileBytes) throw new Error("It is too large to keep.")
        await keep("trace", "zip", "Every step with the page before and after it. Open it at trace.playwright.dev or with playwright show-trace.", withoutCallers(await readFile(trace)))
      })
      await attempt("browser", () => context.close())
      for (const page of seen) await attempt("video", async () => keep("video", "webm", "The whole check, from start to end.", { path: await page.video()!.path() }))
      await attempt("network", () => keep("network", "json", `${entries.length} requests made by the page.`, JSON.stringify(entries, null, 2)))
      if (faults.length > 0) throw new Error(faults.join(" "))
    },
  }
}

/** Records every request of every page. The returned function gives those that still wait for an answer. `refused` hears about a change that came from an action and that the product did not take. */
function watchNetwork(context: BrowserContext, { record, trouble }: Log, origins: string[], after: () => Entry["after"], refused: () => void): () => Entry[] {
  const waiting = new Map<Request, Entry>()
  context.on("request", (request) => {
    const entry: Entry = { at: Date.now(), method: request.method(), url: request.url().slice(0, 2000), type: request.resourceType(), after: after(), status: null, ms: null, body: request.postData()?.slice(0, 2000) ?? null, problem: null }
    record(entry)
    waiting.set(request, entry)
  })
  /** Something outside the product did not answer for it. The gate tells about that. */
  const ofProduct = (url: string) => origins.includes(URL.parse(url)?.origin ?? "")
  const failed = (entry: Entry | undefined, what: string) => {
    const change = entry !== undefined && !["GET", "HEAD", "OPTIONS"].includes(entry.method)
    trouble(`${what}${change ? ". So what was asked for there may not have been done, whatever the page shows" : ""}`)
    if (change && entry.after === "action") refused()
  }
  const settle = (request: Request, problem: string | null) => {
    const entry = waiting.get(request)
    waiting.delete(request)
    if (entry === undefined) return
    entry.ms = Date.now() - entry.at
    entry.problem = problem
    // A page may give up a request for something to read by itself.
    if (problem === null || entry.status !== null || entry.method === "GET" || !ofProduct(entry.url)) return
    const asked = `${entry.method} ${pathOf(entry.url)}`
    // It is not the product's doing when the page was left, or did not want to wait.
    failed(entry, problem.includes("ERR_ABORTED") ? `The page did not wait for the answer to ${asked}` : `The product gave no answer to ${asked}`)
  }
  context.on("response", (response) => {
    const entry = waiting.get(response.request())
    if (entry !== undefined) entry.status = response.status()
    const path = pathOf(response.url())
    // Browsers ask for this by themselves.
    if (response.status() >= 400 && path !== "/favicon.ico" && ofProduct(response.url())) failed(entry, `The product answered ${response.status()} to ${response.request().method()} ${path}`)
  })
  context.on("requestfinished", (request) => settle(request, null))
  context.on("requestfailed", (request) => settle(request, request.failure()?.errorText ?? "failed"))
  // A stream of events never ends, so there is no point in waiting for it.
  return () => [...waiting.values()].filter((entry) => entry.type !== "eventsource" && entry.type !== "websocket")
}

const pathOf = (url: string): string => (URL.parse(url)?.pathname ?? "").slice(0, 200)

/**
 * What a page calls the element with this ref, for example: button "Add". The
 * ref counts only where the browser puts it: after the role and the name, never
 * inside a name or a text, which the page can choose.
 */
export function elementNamed(page: string, ref: string): string | null {
  for (const line of page.split("\n")) {
    const [, role, name = "", marks = ""] = /^\s*- '?([\w-]+)( "(?:[^"\\]|\\.)*"| \/(?:[^/\\]|\\.)*\/)?((?: \[[^\]]*\])*)/.exec(line) ?? []
    if (role !== undefined && marks.includes(` [ref=${ref}]`)) return `${role}${name}`.slice(0, 200)
  }
  return null
}

/** Cuts a long page into parts, at the ends of lines where possible. */
function split(text: string): string[] {
  const parts = [""]
  for (const line of text.split("\n").flatMap((line) => line.match(new RegExp(`.{1,${partLength}}`, "gu")) ?? [""])) {
    if (parts.at(-1)!.length + line.length > partLength) parts.push("")
    parts[parts.length - 1] += `${line}\n`
  }
  return parts.filter((part) => part !== "")
}
