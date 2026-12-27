// The two products as they grow, and the ways in which a release goes wrong. Each
// one is an edit of the folder, as a factory would merge it.

import { cpSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { LiveRecipe } from "../contract"

export const POSTGRES = "postgres@sha256:00bac32e99d4924150fa2a55aa5ae7ef0cea493b04f9484af55219ca20152a57"

/** What each product says under x-daychain.live. Everything else is found in its recipe. */
export const SAID: Record<"shop" | "letters", Partial<LiveRecipe>> = {
  shop: { data: [{ kind: "sqlite", name: "shop", path: "/work/data/shop.db" }], change: ["node", "change.js"], looks: [{ path: "/", holds: "Basket" }], limits: { memoryMb: 128, cpus: 1, pids: 64, diskMb: 512 } },
  letters: { data: [{ kind: "postgres", name: "letters", image: POSTGRES, setting: "DATABASE_URL" }], change: ["bun", "change.ts"], looks: [{ path: "/", holds: "letters are sent" }], over: "beside", limits: { memoryMb: 192, cpus: 1, pids: 64, diskMb: 512 } },
}

type Edit = (change: (file: string, from: string, to: string) => void) => void
const step = (sql: string) => ({ shop: [`  // next step`, `  \`${sql}\`,\n  // next step`] as const, letters: [`// next step`, `${sql}\n// next step`] as const })

export const EDITS: Record<string, { name: string; words: string[]; edit: Edit }> = {
  first: { name: "The shop opens", words: ["Customers can see the products and order them."], edit: () => {} },
  search: {
    name: "Search in the shop", words: ["Customers can search for products by name.", "Customers can leave a note with their order."],
    edit(change) {
      change("change.js", ...step("ALTER TABLE orders ADD COLUMN note TEXT").shop)
      change("server.js", '    if (url.pathname === "/basket")', '    if (url.pathname === "/search") { const found = products.all().filter(one => one.name.toLowerCase().includes((url.searchParams.get("for") ?? "").toLowerCase())); return answer(200, page(`<p>${found.length} found: ${found.map(one => one.name).join(", ")}</p>`)) }\n    if (url.pathname === "/basket")')
      change("server.js", "(product, amount, customer) VALUES (?, ?, ?)", "(product, amount, customer, note) VALUES (?, ?, ?, ?)")
      change("server.js", "const { product, amount, customer } =", "const { product, amount, customer, note = null } =")
      change("server.js", "order.run(product, amount, customer)", "order.run(product, amount, customer, note)")
    },
  },
  /** A file that was never added. It works on the machine of whoever wrote it. */
  silent: { name: "Nicer prices", words: ["Prices look nicer."], edit(change) { change("server.js", 'import { DatabaseSync } from "node:sqlite"', 'import { DatabaseSync } from "node:sqlite"\nimport "./prices.js"') } },
  /** Says that it is ready, and shows an error page with the status 200. */
  wrong: { name: "New front page", words: ["The front page is faster."], edit(change) { change("server.js", 'if (url.pathname === "/") return answer(200, page(', 'if (url.pathname === "/") return answer(200, "<h1>undefined</h1>") ?? answer(200, page(') } },
  /** Looks right. Only whoever orders something sees that it is not. */
  broken: { name: "Faster ordering", words: ["Ordering is faster."], edit(change) { change("server.js", "JSON.parse(text)", "JSON.parse(text).order") } },
  /** Keeps something of every visitor for ever. */
  leak: { name: "Visitors are remembered", words: ["Customers see what they looked at last."], edit(change) { change("server.js", "  const url = new URL(request.url", "  seen.push(Buffer.alloc(1_000_000, 1))\n  const url = new URL(request.url"); change("server.js", "const server =", "const seen = []\nconst server =") } },
  /** The command ends well, both versions say that they are ready, and the older one can no longer take an order. */
  rename: {
    name: "Orders by quantity", words: ["Customers order by quantity."],
    edit(change) { change("change.js", ...step("ALTER TABLE orders RENAME COLUMN amount TO quantity").shop); change("server.js", "(product, amount, customer) VALUES", "(product, quantity, customer) VALUES") },
  },
  /** Needs more room than there is. */
  heavy: { name: "Old orders move to an archive", words: ["The list of orders is shorter."], edit(change) { change("change.js", ...step("CREATE TABLE archive (id INTEGER PRIMARY KEY, body BLOB); INSERT INTO archive (body) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 64) SELECT randomblob(1048576) FROM n").shop) } },
  /** Needs its time before it answers, as large programs do. */
  slow: { name: "A larger shop", words: ["The shop has more products."], edit(change) { change("server.js", 'server.listen(3000, () => console.log("The shop is open."))', 'setTimeout(() => server.listen(3000, () => console.log("The shop is open.")), 14_000)') } },
  /** One page that takes six seconds. */
  report: { name: "A report", words: ["There is a report of all orders."], edit(change) { change("server.js", '    if (url.pathname === "/basket")', '    if (url.pathname === "/report") { await new Promise(done => setTimeout(done, 6_000)); return answer(200, page("<p>The report is ready.</p>")) }\n    if (url.pathname === "/basket")') } },
  /** Pages that no server should send. */
  odd: {
    name: "Odd pages", words: ["There are odd pages."],
    edit(change) { change("server.js", '    if (url.pathname === "/basket")', '    if (url.pathname.startsWith("/odd/")) return request.socket.end({ "/odd/low": "HTTP/1.1 099 Low\\r\\ncontent-length: 2\\r\\n\\r\\nhi", "/odd/high": "HTTP/1.1 999 High\\r\\ncontent-length: 2\\r\\n\\r\\nhi", "/odd/text": "nothing like an answer", "/odd/half": "HTTP/1.1 200 OK\\r\\ncontent-length: 200\\r\\n\\r\\nhalf" }[url.pathname])\n    if (url.pathname === "/basket")') },
  },
  /** A table with more fields than fit in one line of a log. */
  wide: { name: "A form with many fields", words: ["Companies can fill in the long form."], edit(change) { change("change.js", ...step(`CREATE TABLE forms (id INTEGER PRIMARY KEY, ${Array.from({ length: 700 }, (_, i) => `the_answer_to_question_number_${i} TEXT`).join(", ")})`).shop) } },
  /** Entries that go away for good. */
  fewer: { name: "Old orders are cleared", words: ["The list of orders is shorter."], edit(change) { change("change.js", ...step("DELETE FROM orders WHERE id <= 3").shop) } },
  /** Shows a setting and says whether it has its secret, never the secret itself. */
  mode: { name: "Opening hours", words: ["The page says when the shop is open."], edit(change) { change("server.js", '<a href="/basket">Basket</a>', '${process.env.OPENING ?? "always open"} <a href="/basket">Basket</a>') } },
  stamps: {
    name: "Letters with a stamp", words: ["A letter shows its stamp."],
    edit(change) { change("change.ts", ...step("await db`ALTER TABLE letters ADD COLUMN IF NOT EXISTS stamp text NOT NULL DEFAULT 'plain'`").letters); change("web.ts", "letters are sent.</p>", "letters are sent, with a stamp.</p>") },
  },
  /** The same for a database that is a server. It can be carried out twice. */
  words: {
    name: "Letters in your own words", words: ["The field for the text has a better name."],
    edit(change) {
      change("change.ts", ...step("await db`DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'letters' AND column_name = 'body') THEN ALTER TABLE letters RENAME COLUMN body TO words; END IF; END $$`").letters)
      change("web.ts", "INSERT INTO letters (to_name, body)", "INSERT INTO letters (to_name, words)")
    },
  },
}

/** A fresh folder with the product, after these edits, in this order. */
export function productAt(product: "shop" | "letters", folder: string, edits: string[] = []): string {
  cpSync(join(import.meta.dir, product), folder, { recursive: true })
  for (const name of edits) EDITS[name]!.edit((file, from, to) => {
    const path = join(folder, file), text = readFileSync(path, "utf8")
    if (!text.includes(from)) throw new Error(`The edit ${name} does not fit ${file}.`)
    writeFileSync(path, text.replace(from, () => to))
  })
  return folder
}
