// Brings the database into the form that this version needs. Runs before each start.
import { mkdirSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"

mkdirSync("data", { recursive: true })
const db = new DatabaseSync("data/shop.db")
db.exec("PRAGMA journal_mode = WAL")
const steps = [
  `CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, cents INTEGER NOT NULL);
   CREATE TABLE orders (id INTEGER PRIMARY KEY, product INTEGER NOT NULL, amount INTEGER NOT NULL, customer TEXT NOT NULL);
   INSERT INTO products (name, cents) VALUES ('Tomato seeds', 250), ('Watering can', 1900), ('Clay pot', 700);`,
  // next step
]
const { user_version: done } = db.prepare("PRAGMA user_version").get()
for (let i = done; i < steps.length; i++) db.exec(`BEGIN; ${steps[i]}; PRAGMA user_version = ${i + 1}; COMMIT`)
console.log(`The database has form ${steps.length}.`)
