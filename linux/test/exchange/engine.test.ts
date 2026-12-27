import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { complete } from "../../src/backup/complete"
import { migrate } from "../../../engine/src/core/schema"

test("the check of a backup reads the engine's own tables, and misses nothing in them", () => {
  const root = mkdtempSync(join(tmpdir(), "dx-engine-"))
  try {
    mkdirSync(join(root, "engines/a"), { recursive: true })
    const db = new Database(join(root, "engines/a/engine.db")), copied = { root, databases: ["engines/a/engine.db"], live: root, repositories: [], sent: new Map() }
    migrate(db)
    expect(() => complete(copied)).not.toThrow()
    db.exec("PRAGMA foreign_keys = OFF; INSERT INTO evidence(run, id, kind, file, sha256, bytes, at, note) VALUES('v1', 'e1', 'text', 'seen.txt', 'abc', 1, 1, '')")
    expect(() => complete(copied)).toThrow("engines/a/evidence/v1/seen.txt is missing or was changed")
    copied.sent.set("engines/a/evidence/v1/seen.txt", { bytes: 1, sha256: "abc" })
    expect(() => complete(copied)).not.toThrow()
    const columns = (db.query("PRAGMA table_info(task)").all() as { name: string }[]).map(({ name }) => name)
    expect(columns).toContain("commit_id")
    db.close()
  } finally { rmSync(root, { recursive: true, force: true }) }
})
