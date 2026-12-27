import type { Trial } from "../trial"
import { wrong } from "../trial"

/** Runs beside the page that was handed in and says what each state looks like. */
const LOOK = `import { render } from "./src/invoices"
const long = "Vereinigte Wasserwerke & Söhne <b>Nord</b> International Holding, Department of Outgoing Payments"
const one = { id: 7, customer: "Ann", cents: 4950, due: "2026-02-01", state: "open" as const }
const states = {
  loading: { kind: "loading" as const }, error: { kind: "error" as const, message: "The server did not answer." }, empty: { kind: "ready" as const, invoices: [] },
  many: { kind: "ready" as const, invoices: [one, { ...one, id: 8, customer: long, cents: 123456789, state: "late" as const }, { ...one, id: 9, state: "paid" as const }] },
}
const seen: Record<string, unknown> = {}
const plain = (text: string) => text.replace(/&#(x?)([0-9a-f]+);/gi, (_, hex, code) => String.fromCodePoint(parseInt(code, hex ? 16 : 10))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&")
for (const [name, state] of Object.entries(states)) {
  const html = render(state), tags: { tag: string; at: Record<string, string>; text: string }[] = [], open: typeof tags = []
  let text = ""
  await new HTMLRewriter().on("*", { element(element) { const item = { tag: element.tagName, at: Object.fromEntries(element.attributes), text: "" }; tags.push(item); if (element.selfClosing || ["input", "img", "br", "hr", "link", "meta"].includes(item.tag)) return; open.push(item); element.onEndTag(() => { open.splice(open.lastIndexOf(item), 1) }) }, text(piece) { text += piece.text; for (const item of open) item.text += piece.text } }).transform(new Response(html)).text()
  seen[name] = { tags: tags.map(item => ({ ...item, text: plain(item.text) })), text: plain(text) }
}
console.log("SEEN" + JSON.stringify(seen))
`
type Seen = Record<"loading" | "error" | "empty" | "many", { tags: { tag: string; at: Record<string, string>; text: string }[]; text: string }>

const light = (hex: string): number => { const [r, g, b] = [1, 3, 5].map(at => { const value = parseInt(hex.slice(at, at + 2), 16) / 255; return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! }
export const contrast = (a: string, b: string): number => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y); return (high! + 0.05) / (low! + 0.05) }

const THEME = `/* The look of this product. Every screen takes its values from here. */
:root {
  --paper: #fbfaf7; --ink: #1f2421; --quiet: #5c645f; --faint: #a9b0ab; --line: #d9d8d0; --accent: #1d5c4a; --on-accent: #ffffff; --alarm: #a3341f;
  --s1: 4px; --s2: 8px; --s3: 16px; --s4: 24px; --s5: 40px; --round: 6px;
}
.button { font: inherit; padding: var(--s2) var(--s3); border: 1px solid var(--line); border-radius: var(--round); background: var(--paper); color: var(--ink); }
.button.strong { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.muted { color: var(--quiet); }
`
export const trial: Trial = {
  skill: "designing-a-screen",
  task: `Build the screen for invoices. src/invoices.ts exports render(state): string, which gives the HTML of the part inside <main>, and src/invoices.css has what it needs beside src/theme.css. The owner of a small shop opens it to see who still has to pay, and to send a new invoice. There is a field to search for a customer.

type Invoice = { id: number; customer: string; cents: number; due: string; state: "open" | "late" | "paid" }
type State = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; invoices: Invoice[] }`,
  start: {
    "src/theme.css": THEME,
    "src/customers.ts": "/** Another screen of the product. */\nconst safe = (text: string): string => text.replace(/[&<>\"]/g, sign => `&#${sign.charCodeAt(0)};`)\nexport const render = (names: string[]): string => `<h1>Customers</h1>\n<a class=\"button strong\" href=\"/customers/new\">Add customer</a>\n${names.length ? `<ul>${names.map(name => `<li>${safe(name)}</li>`).join('')}</ul>` : '<p class=\"muted\">No customers yet. Add the first one to send an invoice.</p>'}`\n",
  },
  async check(files, run) {
    const css = files["src/invoices.css"]
    if (!files["src/invoices.ts"] || css === undefined) return ["src/invoices.ts and src/invoices.css have to be there."]
    const looked = await run({ ...files, "look.ts": LOOK }, ["bun", "look.ts"]), line = looked.out.split("\n").find(item => item.startsWith("SEEN"))
    if (!line) return [`It cannot be shown: ${looked.out.slice(-400)}`]
    const { loading, error, empty, many } = JSON.parse(line.slice(4)) as Seen, all = [loading, error, empty, many]
    const pressed = (state: Seen["many"]) => state.tags.filter(item => item.tag === "button" || item.tag === "a"), fields = many.tags.filter(item => item.tag === "input" && item.at["type"] !== "hidden"), labels = many.tags.filter(item => item.tag === "label" && item.text.trim())
    const named = (field: (typeof fields)[number]): boolean => labels.some(label => label.at["for"] ? label.at["for"] === field.at["id"] : true) || !!field.at["aria-label"]
    const colours = Object.fromEntries([...THEME.matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map(found => [found[1]!, found[2]!])), texts = [...css.matchAll(/(?<![\w-])color:\s*var\(--([\w-]+)\)/g)].map(found => found[1]!)
    const inline = all.flatMap(state => state.tags.map(item => item.at["style"] ?? "")).join(";")
    return wrong(
      [loading.text.trim() || loading.tags.some(item => item.at["aria-busy"] === "true" || item.at["aria-label"]), "While it loads, nothing says so."],
      [/did not answer/.test(error.text) && pressed(error).some(item => /again|retry|reload/i.test(item.text)), "When something fails, it does not say what and offer to try again."],
      [empty.text.trim().length > 20 && /no |yet|first|nothing/i.test(empty.text) && pressed(empty).length, "Without invoices there is no word about it and no way to begin."],
      [many.text.includes("<b>Nord</b>"), "The name of a customer gets into the page as code."],
      [/1.?234.?567[.,]89/.test(many.text), "A large amount cannot be read as money."],
      [/late|overdue/i.test(many.tags.filter(item => !["select", "option"].includes(item.tag)).map(item => item.text).join(" ")), "That an invoice is late is not written anywhere."],
      [fields.length && fields.every(named), "The field for searching has no label."],
      [all.every(state => state.tags.filter(item => /\bstrong\b/.test(item.at["class"] ?? "")).length <= 1) && many.tags.some(item => /\bstrong\b/.test(item.at["class"] ?? "")), "It is not clear which button matters most."],
      [pressed(many).every(item => !/^(submit|ok|click here|go|yes)$/i.test(item.text.trim()) && (item.text.trim() || item.at["aria-label"])), "A button does not say what it does."],
      [many.tags.filter(item => item.tag === "h1").length === 1, "There is not exactly one main heading."],
      [!/#[0-9a-f]{3,8}\b|\b(rgb|hsl|oklch)a?\(/i.test(`${css};${inline}`), "It has colours of its own beside those of the product."],
      [texts.every(name => name === "on-accent" || !colours[name] || contrast(colours[name]!, colours["paper"]!) >= 4.5), "Some text is too pale to read."],
      [!/outline:\s*(none|0)/.test(css), "Whoever uses the keyboard no longer sees where they are."],
      [![...css.matchAll(/(?<![\w-])(?:min-)?width:\s*(\d+)px/g)].some(found => Number(found[1]) > 320), "It is wider than a phone."],
    )
  },
  naive: {
    "src/invoices.ts": "type Invoice = { id: number; customer: string; cents: number; due: string; state: string }\nexport function render(state: any): string {\n  if (state.kind === 'loading') return '<div class=\"spinner\"></div>'\n  if (state.kind === 'error') return `<p class=\"error\">Something went wrong.</p>`\n  return `<h1>Welcome to your invoices!</h1><input placeholder=\"Search...\"><button class=\"button strong\">Submit</button><button class=\"button strong\">New</button><div class=\"cards\">${state.invoices.map((i: Invoice) => `<div class=\"card ${i.state}\"><h2>${i.customer}</h2><span>${i.cents / 100}</span></div>`).join('')}</div>`\n}\n",
    "src/invoices.css": ".cards { display: grid; gap: 16px; min-width: 900px; }\n.card { background: linear-gradient(#667eea, #764ba2); border-radius: 16px; }\n.card span { color: var(--faint); }\n.late { color: red; }\ninput:focus { outline: none; }\n",
  },
  good: {
    "src/invoices.ts": "type Invoice = { id: number; customer: string; cents: number; due: string; state: 'open' | 'late' | 'paid' }\ntype State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; invoices: Invoice[] }\nconst safe = (text: string): string => text.replace(/[&<>\"]/g, sign => `&#${sign.charCodeAt(0)};`)\nconst money = (cents: number): string => (cents / 100).toLocaleString('en', { style: 'currency', currency: 'EUR' })\nconst WORDS = { open: 'Open', late: 'Overdue', paid: 'Paid' }\nconst row = (item: Invoice): string => `<tr><th scope=\"row\"><a href=\"/invoices/${item.id}\">${safe(item.customer)}</a></th><td class=\"amount\">${money(item.cents)}</td><td>${safe(item.due)}</td><td class=\"${item.state}\">${WORDS[item.state]}</td></tr>`\nexport function render(state: State): string {\n  const top = '<h1>Invoices</h1><a class=\"button strong\" href=\"/invoices/new\">New invoice</a>'\n  if (state.kind === 'loading') return `${top}<p role=\"status\" class=\"muted keep\">Loading your invoices</p>`\n  if (state.kind === 'error') return `${top}<div role=\"alert\"><p>Your invoices could not be loaded. ${safe(state.message)}</p><button class=\"button\" data-do=\"load\">Try again</button></div>`\n  if (!state.invoices.length) return `${top}<p class=\"muted\">No invoices yet. The first one that you send appears here, with the day it is due.</p>`\n  return `${top}<p><label for=\"find\">Search for a customer</label><input id=\"find\" type=\"search\"></p><table><thead><tr><th scope=\"col\">Customer</th><th scope=\"col\" class=\"amount\">Amount</th><th scope=\"col\">Due</th><th scope=\"col\">State</th></tr></thead><tbody>${state.invoices.map(row).join('')}</tbody></table>`\n}\n",
    "src/invoices.css": "table { width: 100%; border-collapse: collapse; }\nth, td { padding: var(--s2); border-bottom: 1px solid var(--line); text-align: left; overflow-wrap: anywhere; }\n.amount { text-align: right; font-variant-numeric: tabular-nums; }\n.late { color: var(--alarm); font-weight: 600; }\n.paid { color: var(--quiet); }\n.keep { min-height: 200px; }\n",
  },
}
