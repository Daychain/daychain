// Makes the pictures with which the made-up Garden shop proves its promises. They are in the repository, so this only runs
// when one of them has to change:
//
//   PLAYWRIGHT=<folder of an installed playwright> bun dev/factory/pictures.ts

import { mkdirSync } from "node:fs"
import { join } from "node:path"

const leaf = (hue: number): string => `<svg viewBox="0 0 80 60"><rect width="80" height="60" fill="hsl(${hue} 30% 88%)"/><path d="M40 52C40 30 22 24 16 12 34 14 40 26 40 34 40 26 48 14 64 12 58 26 40 30 40 52Z" fill="hsl(${hue} 38% 38%)"/></svg>`
const plant = (name: string, price: string, hue: number, note = ""): string => `<li>${leaf(hue)}<b>${name}</b><span>${note ? `<em>${note}</em>` : price}</span></li>`
const page = (title: string, body: string, basket = 0): string => `<header><strong>Garden shop</strong><nav>Plants &nbsp; Seeds &nbsp; Orders</nav><span class="basket">Basket${basket ? ` <i>${basket}</i>` : ""}</span></header><main><h1>${title}</h1>${body}</main>`
const search = (words: string, body: string): string => page("Plants", `<label>Find a plant<input value="${words}"></label>${body}`)
const order = (body: string): string => page("Order 2 418", `<ul class="lines"><li><b>Sword fern</b><span>12.00</span></li><li><b>Lavender, three pots</b><span>22.50</span></li></ul><p class="sum">Together 34.50</p>${body}`)

const PAGES: Record<string, string> = {
  "cancel-button": order(`<p>Placed ten minutes ago.</p><button>Cancel this order</button>`),
  "cancel-done": order(`<p class="good"><b>Order cancelled.</b> 34.50 is paid back.</p>`),
  "cancel-late": order(`<p>Placed two hours ago. This order is being packed.</p>`),
  "cancel-list": page("Your orders", `<ul class="lines"><li><b>Order 2 418</b><span><em>Cancelled</em></span></li><li><b>Order 2 377</b><span>18.00</span></li><li><b>Order 2 301</b><span>41.20</span></li></ul>`),
  "basket-full": page("Basket", `<ul class="lines"><li><b>Sword fern</b><span>12.00</span></li><li><b>Climbing rose</b><span>8.50</span></li></ul><p class="sum">Together 20.50</p><button>Order</button>`, 2),
  "basket-sold": page("Basket", `<ul class="lines"><li><b>Climbing rose</b><span>12.00</span></li><li><b>Sword fern</b><span><em>Sold out</em></span></li></ul><p class="sum">Together 12.00</p><button>Order</button>`, 2),
  "basket-wrong": page("Basket", `<ul class="lines"><li><b>Climbing rose</b><span>12.00</span></li><li><b>Sword fern</b><span><em>Sold out</em></span></li></ul><p class="sum">Together 20.50</p><button>Order</button>`, 2),
  "search-found": search("fern", `<ul class="plants">${plant("Sword fern", "12.00", 130)}${plant("Maidenhair fern", "9.50", 96)}${plant("Climbing rose", "", 350, "Sold out")}</ul>`),
  "search-none": search("bicycle", `<p>No plant has this name.</p>`),
}
const STYLE = `*{box-sizing:border-box;margin:0}body{font:15px/1.5 system-ui;color:#23301f;background:#fff}header{display:flex;gap:28px;align-items:center;padding:14px 28px;border-bottom:1px solid #dde5d8}header strong{color:#2f6b34}nav{flex:1;color:#5b6a55}.basket i{font-style:normal;background:#2f6b34;color:#fff;border-radius:9px;padding:0 7px}main{padding:24px 28px}h1{font-size:22px;margin-bottom:14px}ul{list-style:none;padding:0}.lines li{display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #eef2ec;max-width:520px}.sum{margin:12px 0 18px;font-weight:600}button{margin-top:16px;border:0;border-radius:6px;background:#2f6b34;color:#fff;font:inherit;padding:9px 18px}em{font-style:normal;color:#9a3b1f}.good{color:#2f6b34;background:#edf5ea;padding:10px 14px;border-radius:6px;max-width:520px}label{display:block;color:#5b6a55}input{display:block;font:inherit;width:320px;padding:8px 12px;border:1px solid #b9c7b2;border-radius:6px;margin:4px 0 18px}.plants{display:flex;gap:18px}.plants li{width:190px}.plants svg{border-radius:8px;display:block;margin-bottom:6px}.plants b,.plants span{display:block}`

const from = process.env.PLAYWRIGHT
if (!from) throw new Error("Set PLAYWRIGHT to the folder of an installed playwright.")
const { chromium } = (await import(join(from, "index.mjs"))) as { chromium: { launch: () => Promise<any> } }
const folder = join(import.meta.dir, "pictures")
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch()
try {
  const tab = await browser.newPage({ viewport: { width: 760, height: 440 } })
  for (const [name, body] of Object.entries(PAGES)) {
    await tab.setContent(`<!doctype html><style>${STYLE}</style>${body}`)
    await tab.screenshot({ path: join(folder, `${name}.png`) })
  }
  console.log(`${Object.keys(PAGES).length} pictures.`)
} finally {
  await browser.close()
}
