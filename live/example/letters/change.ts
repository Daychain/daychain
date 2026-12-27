// Brings the database into the form that this version needs. Runs before each start.
import { SQL } from "bun"

const db = new SQL(process.env.DATABASE_URL!)
await db`CREATE TABLE IF NOT EXISTS letters (id serial PRIMARY KEY, to_name text NOT NULL, body text NOT NULL, written timestamptz NOT NULL DEFAULT now(), sent timestamptz)`
// next step
console.log("The database is ready.")
await db.end()
