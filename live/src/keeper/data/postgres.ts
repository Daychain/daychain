// PostgreSQL for one place. The keeper runs it, makes its password and gives the
// product the address. It is on the closed network of its place and nowhere else.
// Copies and checks run in its own container with its own programs.

import { randomBytes } from "node:crypto"
import { statSync } from "node:fs"
import { containerName, type DataLook, type DataStore, type Moved, type SetAside, volumeName } from "../../../contract"
import { Stop } from "../../words"
import type { Box } from "../box"
import type { HandedStore } from "../handed"
import type { Spot } from "./index"
import { before, type taker } from "./inside"

type Pg = Extract<DataStore, { kind: "postgres" }>
export interface PostgresStore {
  user: string
  ready(spot: Spot, store: Pg, address: string, own: () => Promise<void>): Promise<void>
  address(spot: Spot, store: Pg, address: string): string
  look(spot: Spot, store: Pg, database?: string): Promise<DataLook>
  copy(spot: Spot, store: Pg, to: string): Promise<DataLook>
  restore(spot: Spot, store: Pg, from: string): Promise<DataLook>
  empty(spot: Spot, store: Pg): Promise<void>
  /** What stands in one copy and not in another one. Both are opened beside the live database, which nobody touches. */
  aside(spot: Spot, store: Pg, newer: string, older: string, take: ReturnType<typeof taker>, moved: Moved[][]): Promise<SetAside["tables"]>
  room(spot: Spot, store: Pg): Promise<{ usedMb: number; freeMb: number; sizeMb: number }>
  stop(spot: Spot, store: Pg): Promise<void>
  remove(spot: Spot, store: Pg): Promise<void>
}

const DATABASE = "app", NEW = "app_new", OLD = "app_old", CHECK = "app_check", NEWER = "app_newer", OLDER = "app_older"
/** The rows of one database go through a pipe into the other as sums, inside the container. $1 and $2: the databases, $3: the sums of the older one, $4: the question. */
const BESIDE = 'psql -U app -d "$2" -v ON_ERROR_STOP=1 -X -q -A -t -c "$3" | psql -U app -d "$1" -v ON_ERROR_STOP=1 -X -q -A -t -c "CREATE TEMP TABLE was (sum text)" -c "\\copy was from pstdin" -c "$4"'
/** One line of JSON. Names and numbers only, and for each column a sum over all its values that does not depend on the order. */
const FORM = `SELECT json_build_object(
 'columns', coalesce((SELECT json_agg(json_build_object('table', table_name, 'column', column_name, 'type', upper(udt_name), 'required', is_nullable = 'NO', 'hasDefault', column_default IS NOT NULL OR is_identity = 'YES' OR is_generated <> 'NEVER') ORDER BY table_name, ordinal_position) FROM information_schema.columns WHERE table_schema = 'public'), '[]'),
 'rules', (SELECT coalesce(json_agg(r), '[]') FROM (
   SELECT tablename AS "table", indexname AS name, indexdef NOT LIKE 'CREATE UNIQUE%' AS plain, 'sha256:' || encode(sha256(indexdef::bytea), 'hex') AS text FROM pg_indexes WHERE schemaname = 'public'
   UNION ALL SELECT c.relname, o.conname, false, 'sha256:' || encode(sha256(pg_get_constraintdef(o.oid)::bytea), 'hex') FROM pg_constraint o JOIN pg_class c ON c.oid = o.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND o.contype <> 'n'
   UNION ALL SELECT c.relname, t.tgname, false, 'sha256:' || encode(sha256(pg_get_triggerdef(t.oid)::bytea), 'hex') FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal
   ORDER BY 1, 2) r),
 'tables', (SELECT coalesce(json_agg(table_name ORDER BY table_name), '[]') FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'))`

export function createPostgres(o: { box: Box; handed: HandedStore }): PostgresStore {
  const { box } = o, user = "999:999"
  const named = (spot: Spot, store: Pg) => containerName(spot.place, "data", store.name)
  const sealed = (spot: Spot, store: Pg) => `${spot.place}-data-${store.name}`
  const password = (spot: Spot, store: Pg): string => {
    const known = o.handed.open(sealed(spot, store))?.get("POSTGRES_PASSWORD")
    if (known) return known
    const made = randomBytes(24).toString("base64url")
    o.handed.seal(sealed(spot, store), new Map([["POSTGRES_PASSWORD", made]]))
    return made
  }
  const run = (spot: Spot, store: Pg, words: string[], more: { from?: string; to?: string; ms?: number } = {}) => box.exec(named(spot, store), words, { user, ms: 30 * 60_000, ...more })
  const sql = (spot: Spot, store: Pg, text: string, database = "postgres") => run(spot, store, ["psql", "-U", DATABASE, "-d", database, "-v", "ON_ERROR_STOP=1", "-X", "-q", "-A", "-t", "-c", text])
  const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`
  const has = async (spot: Spot, store: Pg, name: string) => (await sql(spot, store, `SELECT 1 FROM pg_database WHERE datname = '${name}'`)) === "1"

  /** Into a database of another name first. Then the two change names, so there is always a whole one. */
  async function fill(spot: Spot, store: Pg, from: string | null): Promise<void> {
    if (!(await has(spot, store, DATABASE)) && (await has(spot, store, OLD))) await sql(spot, store, `ALTER DATABASE ${OLD} RENAME TO ${DATABASE}`)
    await sql(spot, store, `DROP DATABASE IF EXISTS ${NEW} WITH (FORCE)`)
    await sql(spot, store, `CREATE DATABASE ${NEW}`)
    if (from) await run(spot, store, ["pg_restore", "-U", DATABASE, "-d", NEW, "--no-owner", "--exit-on-error"], { from })
    await sql(spot, store, `DROP DATABASE IF EXISTS ${OLD} WITH (FORCE)`)
    if (await has(spot, store, DATABASE)) {
      await sql(spot, store, `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${DATABASE}'`)
      await sql(spot, store, `ALTER DATABASE ${DATABASE} RENAME TO ${OLD}`)
    }
    await sql(spot, store, `ALTER DATABASE ${NEW} RENAME TO ${DATABASE}`)
    await sql(spot, store, `DROP DATABASE IF EXISTS ${OLD} WITH (FORCE)`)
  }

  const pg: PostgresStore = {
    user,
    async ready(spot, store, address, own) {
      const name = named(spot, store), state = await box.state(name)
      if (!state) await box.volume(volumeName(spot.place, store.name), spot.place)
      if (!state) await own()
      const handed = o.handed.put(sealed(spot, store), new Map([["POSTGRES_PASSWORD", password(spot, store)]]), { uid: 999, gid: 999 })
      await box.create({
        name, image: store.image, place: spot.place, what: "the database", network: { name: spot.network, address }, user, workdir: "/", handed, limits: { memoryMb: spot.memoryMb, cpus: 1, pids: 256 },
        settings: { POSTGRES_USER: DATABASE, POSTGRES_DB: DATABASE, PGDATA: "/var/lib/postgresql/data/pg", POSTGRES_INITDB_ARGS: "--auth-host=scram-sha-256" },
        command: ["docker-entrypoint.sh", "postgres"], memory: ["/var/run/postgresql"], mounts: [{ volume: volumeName(spot.place, store.name), to: "/var/lib/postgresql/data" }],
      })
      if (!(await box.state(name))?.running) await box.start(name)
      await box.keepAlive(name, 5)
      for (const until = Date.now() + 60_000; ; await Bun.sleep(150)) {
        // Over the network, because the first start runs a second time with only its own socket open.
        if (await run(spot, store, ["pg_isready", "-q", "-h", address, "-U", DATABASE, "-d", "postgres"]).then(() => true, () => false)) break
        if (Date.now() > until) throw new Stop("The database did not start within a minute.")
      }
      // Killed in the middle of putting a copy back: the names tell what is whole.
      if (!(await has(spot, store, DATABASE)) && (await has(spot, store, OLD))) await sql(spot, store, `ALTER DATABASE ${OLD} RENAME TO ${DATABASE}`)
    },
    address: (spot, store, address) => `postgres://${DATABASE}:${password(spot, store)}@${address}:5432/${DATABASE}`,
    async look(spot, store, database = DATABASE) {
      const { columns, rules, tables } = JSON.parse(await sql(spot, store, FORM, database)) as { columns: DataLook["form"][number]["columns"]; rules: DataLook["form"][number]["rules"]; tables: string[] }
      const look: DataLook = { form: [{ store: store.name, columns, rules }], rows: [], sums: [] }
      for (const table of tables) {
        const mine = columns.filter(column => column.table === table)
        const sums = mine.map(column => `coalesce(sum(('x' || substr(md5(coalesce(${quoted(column.column)}::text, '\\N')), 1, 14))::bit(56)::bigint), 0)::text`), filled = mine.map(column => `count(nullif(${quoted(column.column)}::text, ''))`)
        const [rows, ...values] = (await sql(spot, store, `SELECT ${["count(*)", ...sums, ...filled].join(", ")} FROM ${quoted(table)}`, database)).split("|")
        look.rows.push({ store: store.name, table, count: Number(rows) })
        mine.forEach((column, i) => look.sums.push({ store: store.name, table, column: column.column, sum: values[i]!, filled: Number(values[mine.length + i]) }))
      }
      return look
    },
    async copy(spot, store, to) {
      await run(spot, store, ["pg_dump", "-U", DATABASE, "-d", DATABASE, "-Fc", "--no-owner"], { to })
      if (!statSync(to).size) throw new Stop("The copy of the database is empty.")
      // Really put back once, beside the live one, and counted there.
      await sql(spot, store, `DROP DATABASE IF EXISTS ${CHECK} WITH (FORCE)`)
      await sql(spot, store, `CREATE DATABASE ${CHECK}`)
      try {
        await run(spot, store, ["pg_restore", "-U", DATABASE, "-d", CHECK, "--no-owner", "--exit-on-error"], { from: to })
        return await pg.look(spot, store, CHECK)
      } finally { await sql(spot, store, `DROP DATABASE IF EXISTS ${CHECK} WITH (FORCE)`) }
    },
    async restore(spot, store, from) { await fill(spot, store, from); return pg.look(spot, store) },
    empty: (spot, store) => fill(spot, store, null),
    async aside(spot, store, newer, older, take, moved) {
      const drop = async () => { for (const name of [NEWER, OLDER]) await sql(spot, store, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`) }
      try {
        await drop()
        for (const [name, from] of [[NEWER, newer], [OLDER, older]] as const) {
          await sql(spot, store, `CREATE DATABASE ${name}`)
          await run(spot, store, ["pg_restore", "-U", DATABASE, "-d", name, "--no-owner", "--exit-on-error"], { from })
        }
        const form = async (name: string) => JSON.parse(await sql(spot, store, FORM, name)) as { columns: { table: string; column: string }[]; tables: string[] }, now = await form(NEWER), then = await form(OLDER), found: SetAside["tables"] = []
        for (const table of now.tables) {
          const fields = (one: typeof now, of: string) => one.columns.filter(column => column.table === of).map(column => column.column), was = before(moved, store.name, table), columns = fields(now, table), had = fields(then, was), both = columns.filter(name => had.includes(before(moved, store.name, table, name))), only = columns.filter(name => !both.includes(name))
          if (!columns.length) continue
          const sum = (row: string, name = (now: string) => now) => `md5(ARRAY[${both.map(one => `${row}${quoted(name(one))}::text`).join(", ")}]::text)`, shown = `(SELECT json_agg(v ORDER BY i) FROM unnest(ARRAY[${columns.map(name => `left(t.${quoted(name)}::text, 2001)`).join(", ")}]) WITH ORDINALITY AS u(v, i))`
          const sure = both.length ? "n > coalesce(c, 0)" : "true", unsure = only.length ? `NOT (${sure}) AND (${only.map(name => `coalesce(t.${quoted(name)}::text, '') <> ''`).join(" OR ")})` : "false"
          const from = both.length ? `(SELECT s.*, ${sum("s.")} AS dc_sum, row_number() OVER (PARTITION BY ${sum("s.")}) AS n FROM ${quoted(table)} s) t LEFT JOIN (SELECT sum, count(*) AS c FROM was GROUP BY sum) w ON w.sum = t.dc_sum` : `${quoted(table)} t`
          const question = `SELECT json_build_object('all', (SELECT count(*) FROM ${from} WHERE ${sure}), 'perhaps', (SELECT count(*) FROM ${from} WHERE ${unsure}), 'rows', coalesce((SELECT json_agg(r ORDER BY k) FROM (SELECT ${shown} AS r, CASE WHEN ${sure} THEN 0 ELSE 1 END AS k FROM ${from} WHERE (${sure}) OR (${unsure}) ORDER BY k LIMIT 1000) x), '[]'::json))`
          const older = both.length ? `COPY (SELECT ${sum("o.", name => before(moved, store.name, table, name))} FROM ${quoted(was)} o) TO STDOUT` : "COPY (SELECT 1 WHERE false) TO STDOUT"
          const answer = JSON.parse(await run(spot, store, ["bash", "-o", "pipefail", "-c", BESIDE, "bash", NEWER, OLDER, older, question])) as { all: number; perhaps: number; rows: (string | null)[][] }, rows: (string | null)[][] = []
          for (const row of answer.rows) take(rows, row)
          if (answer.all || answer.perhaps) found.push({ store: store.name, table, columns, rows, all: answer.all, perhaps: answer.perhaps })
        }
        return found
      } finally { await drop().catch(() => {}) }
    },
    async room(spot, store) {
      const [used, disk] = [await run(spot, store, ["du", "-sk", "/var/lib/postgresql/data"]), await run(spot, store, ["df", "-Pk", "/var/lib/postgresql/data"])]
      const [, size = "0", , free = "0"] = disk.split("\n").at(-1)!.trim().split(/\s+/)
      return { usedMb: parseInt(used) / 1024, freeMb: Number(free) / 1024, sizeMb: Number(size) / 1024 }
    },
    stop: (spot, store) => box.stop(named(spot, store), 30),
    async remove(spot, store) {
      await box.remove(named(spot, store))
      o.handed.take(sealed(spot, store))
      o.handed.unseal(sealed(spot, store))
    },
  }
  return pg
}
