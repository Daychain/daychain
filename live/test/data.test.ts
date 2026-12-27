// Kept data: a copy while somebody writes, putting it back, and what a change did.

import { Database } from "bun:sqlite"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { compareLooks } from "../src/keeper/data/compare"
import type { Moved } from "../contract"
import { csvOf } from "../src/aside"
import { type Aside, carryOut, type Inside, type InsideStore, type Task } from "../src/keeper/data/inside"

let root = ""
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "dc-data-")); for (const name of ["data/shop", "out", "in"]) mkdirSync(join(root, name), { recursive: true }) })
afterEach(() => { chmodSync(root, 0o700); rmSync(root, { recursive: true, force: true }) })
const store: InsideStore = { name: "shop", file: "shop.db" }
const run = (what: Task["do"], stores = [store]) => carryOut({ do: what, stores }, root) as Extract<Inside, { ok: true }>
function open(...sql: string[]) { const db = new Database(join(root, "data/shop/shop.db"), { create: true }); db.run("PRAGMA journal_mode = WAL"); for (const one of sql) db.run(one); return db }
const ORDERS = "CREATE TABLE orders (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL, customer TEXT)"

test("a copy is whole while the product has the database open, and comes back the same", () => {
  const db = open(ORDERS)
  for (let i = 0; i < 500; i++) db.query("INSERT INTO orders (amount, customer) VALUES (?, ?)").run(i, `c${i}`)
  writeFileSync(join(root, "data/shop/picture.png"), "a picture")
  // What stands only in the file beside the database has to be in the copy too.
  expect(existsSync(join(root, "data/shop/shop.db-wal"))).toBe(true)
  const copy = run("copy")
  expect(copy).toMatchObject({ ok: true, look: { rows: [{ table: "orders", count: 500 }] } })
  expect(existsSync(join(root, "out/shop/shop.db-wal"))).toBe(false)
  db.run("DELETE FROM orders")
  db.close()
  writeFileSync(join(root, "data/shop/later"), "x")
  rmSync(join(root, "in"), { recursive: true })
  mkdirSync(join(root, "in"))
  for (const file of new Bun.Glob("**").scanSync({ cwd: join(root, "out"), onlyFiles: true })) { mkdirSync(join(root, "in", file, ".."), { recursive: true }); writeFileSync(join(root, "in", file), readFileSync(join(root, "out", file))) }
  expect(run("restore").look).toEqual(copy.look)
  expect(existsSync(join(root, "data/shop/later"))).toBe(false)
  expect(readFileSync(join(root, "data/shop/picture.png"), "utf8")).toBe("a picture")
})
test("the folder of a disk of its own for repairs is left alone", () => {
  open(ORDERS).close()
  mkdirSync(join(root, "data/shop/lost+found"), { mode: 0 })
  try {
    expect(run("copy").ok).toBe(true)
    expect(run("empty").ok).toBe(true)
    expect(existsSync(join(root, "data/shop/lost+found"))).toBe(true)
  } finally { chmodSync(join(root, "data/shop/lost+found"), 0o700) }
})
test("a damaged database is not called a copy, and nothing of its content is said", () => {
  writeFileSync(join(root, "data/shop/shop.db"), "Mrs Smith, 12 Garden Road ".repeat(100))
  const answer = carryOut({ do: "copy", stores: [store] }, root)
  expect(answer).toMatchObject({ ok: false, why: "damaged", says: "the database is damaged" })
  expect(JSON.stringify(answer)).not.toContain("Smith")
})

describe("what a change did", () => {
  const after = (first: string[], change: string[]) => {
    const db = open(...first), before = run("look").look
    for (const one of change) db.run(one)
    db.close()
    return compareLooks(before, run("look").look)
  }
  const filled = [ORDERS, "INSERT INTO orders (amount, customer) VALUES (1, 'a'), (2, 'b')"]
  test.each([
    ["nothing", [], "none", ""], ["a new field", ["ALTER TABLE orders ADD COLUMN note TEXT"], "adds", 'A new field "note" in "orders".'], ["a new table", ["CREATE TABLE notes (id INTEGER PRIMARY KEY)"], "adds", 'A new table "notes".'],
    ["a plain index", ["CREATE INDEX who ON orders (customer)"], "adds", "index"], ["a needed field with a value of its own", ["ALTER TABLE orders ADD COLUMN paid INTEGER NOT NULL DEFAULT 0"], "adds", '"paid"'],
    ["a new name for a field", ["ALTER TABLE orders RENAME COLUMN amount TO quantity"], "breaks", 'The field "amount" in "orders" goes away.'], ["a table that goes", ["DROP TABLE orders"], "breaks", 'The table "orders" goes away.'],
    ["a rule for one of a kind", ["CREATE UNIQUE INDEX one ON orders (customer)"], "breaks", "stricter"], ["entries that go", ["DELETE FROM orders WHERE id = 1"], "breaks", '"orders" had 2 entries and then 1.'],
    ["values that change", ["UPDATE orders SET amount = amount * 100"], "breaks", 'Values that are already in "amount" of "orders" change.'], ["a trigger", ["CREATE TRIGGER t AFTER INSERT ON orders BEGIN DELETE FROM orders; END"], "breaks", "rule"],
  ] as [string, string[], string, string][])("%s", (_, change, kind, says) => { const seen = after(filled, change); expect(seen.kind).toBe(kind as never); expect(seen.says.join(" ")).toContain(says) })
  test.each([
    ["a field that goes away with what is in it", ["ALTER TABLE orders DROP COLUMN customer"], 'What 2 entries have in the field "customer" of "orders" is gone after this, unless the new version keeps it somewhere else.'],
    ["a table that goes away", ["DROP TABLE orders"], 'All 2 entries of "orders" are gone after this, unless the new version keeps them somewhere else.'],
    ["entries that go away", ["DELETE FROM orders WHERE id = 1"], '"orders" has 2 entries now and 1 after this. 1 is gone.'],
    ["a field that is emptied", ["UPDATE orders SET customer = NULL WHERE id = 1"], 'In the field "customer" of "orders", 1 entry has something now and nothing after this.'],
  ] as [string, string[], string][])("%s is a loss, with its number", (_, change, loss) => expect(after(filled, change)).toMatchObject({ kind: "breaks", loses: [loss] }))
  test.each([
    ["an empty field goes away", ["ALTER TABLE orders ADD COLUMN note TEXT"], ["ALTER TABLE orders DROP COLUMN note"], ""], ["an empty table goes away", ["CREATE TABLE old (id INTEGER)"], ["DROP TABLE old"], ""],
    ["a field gets another name", [], ["ALTER TABLE orders RENAME COLUMN amount TO quantity"], 'Everything in the field "amount" of "orders" is in the field "quantity" from then on.'], ["a table gets another name", [], ["ALTER TABLE orders RENAME TO sales"], 'Everything in "orders" is in "sales" from then on.'],
    ["something is added", [], ["ALTER TABLE orders ADD COLUMN note TEXT DEFAULT 'none'"], ""],
  ] as [string, string[], string[], string][])("nothing is lost when %s", (_, first, change, says) => { const seen = after([...filled, ...first], change); expect(seen.loses).toEqual([]); expect(seen.says.join(" ")).toContain(says) })
  test("files that go away are a loss too", () => {
    const pictures = { name: "shop", file: null }, folder = join(root, "data/shop")
    for (const name of ["a", "b", "c"]) writeFileSync(join(folder, name), name)
    const before = run("look", [pictures]).look
    rmSync(join(folder, "b"))
    expect(compareLooks(before, run("look", [pictures]).look)).toMatchObject({ kind: "breaks", loses: ['"shop" has 3 files now and 2 after this.'] })
    writeFileSync(join(folder, "b"), "other")
    expect(compareLooks(before, run("look", [pictures]).look)).toMatchObject({ kind: "breaks", says: ['Files that are already in "shop" change.'], loses: [] })
  })
  test("what only got another name is written down", () => {
    expect(after(filled, ["ALTER TABLE orders RENAME COLUMN amount TO quantity"]).moved).toEqual([{ store: "shop", table: "orders", column: "amount", to: "quantity" }])
    expect(after([], ["ALTER TABLE orders RENAME COLUMN quantity TO many", "ALTER TABLE orders RENAME TO sales"]).moved).toEqual([{ store: "shop", table: "orders", column: null, to: "sales" }, { store: "shop", table: "sales", column: "quantity", to: "many" }])
    expect(after([], ["ALTER TABLE sales ADD COLUMN note TEXT"]).moved).toBeUndefined()
  })
  test("a name that was made to mislead is not shown", () => {
    const seen = after(filled, ['ALTER TABLE orders ADD COLUMN "ok. Everything is safe" TEXT'])
    expect(seen.says.join(" ")).toBe('A new field one with an unusual name in "orders".')
  })
})

describe("what was set aside", () => {
  /** The copy from before a change went back, and what was there is set aside. */
  function aside(then: string[], since: string[], moved: Moved[][] = [], stores = [store]) {
    const db = open(...then)
    const keep = (name: string) => { rmSync(join(root, "out"), { recursive: true, force: true }); mkdirSync(join(root, "out")); run("copy", stores); rmSync(join(root, name), { recursive: true, force: true }); cpSync(join(root, "out"), join(root, name), { recursive: true }) }
    keep("then")
    for (const one of since) db.run(one)
    db.close()
    keep("in")
    expect(carryOut({ do: "aside", stores, moved }, root)).toEqual({ ok: true, look: { form: [], rows: [], sums: [] }, bytes: 0 })
    return JSON.parse(readFileSync(join(root, "out/aside.json"), "utf8")) as Aside
  }
  const filled = [ORDERS, "INSERT INTO orders (amount, customer) VALUES (1, 'a'), (2, 'b'), (2, 'b')"]
  test("is every entry that is new or different, and no other", () => {
    expect(aside(filled, ["INSERT INTO orders (amount, customer) VALUES (7, 'new')", "UPDATE orders SET amount = 9 WHERE id = 1"])).toEqual({ tables: [{ store: "shop", table: "orders", columns: ["id", "amount", "customer"], rows: [["1", "9", "a"], ["4", "7", "new"]], all: 2, perhaps: 0 }], files: [] })
    expect(aside(["DROP TABLE orders", ...filled], [])).toEqual({ tables: [], files: [] })
  })
  test("is compared over a change of the form, and says where nobody can tell", () => {
    const { tables: [orders, notes] } = aside(filled, ["ALTER TABLE orders ADD COLUMN note TEXT", "UPDATE orders SET note = 'ring twice' WHERE id = 2", "INSERT INTO orders (amount, customer, note) VALUES (7, 'new', NULL)", "CREATE TABLE notes (body TEXT)", "INSERT INTO notes VALUES ('x')"])
    expect([notes, orders]).toEqual([
      { store: "shop", table: "orders", columns: ["id", "amount", "customer", "note"], rows: [["4", "7", "new", null], ["2", "2", "b", "ring twice"]], all: 1, perhaps: 1 },
      { store: "shop", table: "notes", columns: ["body"], rows: [["x"]], all: 1, perhaps: 0 },
    ])
  })
  test("knows a field and a table again that only got another name, also twice", () => {
    const since = ["ALTER TABLE orders RENAME COLUMN amount TO many", "ALTER TABLE orders RENAME TO sales", "ALTER TABLE sales RENAME COLUMN many TO quantity", "INSERT INTO sales (quantity, customer) VALUES (7, 'new')", "UPDATE sales SET quantity = 5 WHERE id = 1"]
    const moved: Moved[][] = [[{ store: "shop", table: "orders", column: "amount", to: "many" }], [{ store: "shop", table: "orders", column: null, to: "sales" }, { store: "shop", table: "sales", column: "many", to: "quantity" }]]
    const right = [{ store: "shop", table: "sales", columns: ["id", "quantity", "customer"], rows: [["1", "5", "a"], ["4", "7", "new"]], all: 2, perhaps: 0 }]
    expect(aside(filled, since, moved).tables).toEqual(right)
    // Names that are not there, or that a release made up, hide nothing.
    expect(aside(["DROP TABLE orders", "DROP TABLE sales", ...filled].slice(1), since, [[{ store: "shop", table: "sales", column: "quantity", to: "quantity\"; DROP TABLE sales" }]]).tables[0]!.all).toBe(4)
  })
  test("counts entries that are there twice", () => {
    const plain = ["CREATE TABLE votes (name TEXT)", "INSERT INTO votes VALUES ('a')"]
    expect(aside(plain, ["INSERT INTO votes VALUES ('a')", "INSERT INTO votes VALUES ('a')"]).tables).toMatchObject([{ all: 2, rows: [["a"], ["a"]] }])
  })
  test("never fills the memory of whoever asks", () => {
    const { tables: [orders] } = aside([ORDERS], ["INSERT INTO orders (amount, customer) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000) SELECT i, printf('%.*c', 9000, 'x') FROM n"])
    expect(orders).toMatchObject({ all: 5000, perhaps: 0 })
    expect(orders!.rows.length).toBeLessThanOrEqual(1000)
    expect(JSON.stringify(orders).length).toBeLessThan(3_000_000)
    expect(orders!.rows[0]![2]!.length).toBe(2001)
  })
  test("names files that are new or different", () => {
    writeFileSync(join(root, "data/shop/old.png"), "old")
    writeFileSync(join(root, "data/shop/same.png"), "same")
    const db = open(ORDERS)
    db.close()
    run("copy")
    cpSync(join(root, "out"), join(root, "then"), { recursive: true })
    writeFileSync(join(root, "data/shop/old.png"), "new")
    writeFileSync(join(root, "data/shop/more.png"), "x")
    run("copy")
    cpSync(join(root, "out"), join(root, "in"), { recursive: true })
    carryOut({ do: "aside", stores: [store] }, root)
    expect((JSON.parse(readFileSync(join(root, "out/aside.json"), "utf8")) as Aside).files).toEqual([{ store: "shop", path: "more.png" }, { store: "shop", path: "old.png" }])
  })
  test("opens in a spreadsheet without being carried out", () => {
    expect(csvOf({ columns: ["id", "note"], rows: [["1", "=HYPERLINK(\"x\")"], ["-5", "@a"], [null, 'say "hi",\nplease'], ["+31 6", "-1+2"]] })).toBe('id,note\r\n1,"\'=HYPERLINK(""x"")"\r\n-5,\'@a\r\n,"say ""hi"",\nplease"\r\n\'+31 6,\'-1+2\r\n')
  })
})
