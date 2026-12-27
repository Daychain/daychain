import { afterAll, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { randomBytes } from "node:crypto"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { forBackup, openVault, privateFile } from "../src/index"
import { forms, inFolder, inText, processes } from "./traces"

const root = mkdtempSync(join(tmpdir(), "daychain-leak-")), home = join(root, "service")
afterAll(() => rmSync(root, { recursive: true, force: true }))
/** With signs that look different in an address, in JSON and in HTML. */
const madeUp = (): string => `mU+${randomBytes(9).toString("hex")}/"&<${randomBytes(6).toString("base64")}`
const values = { key: madeUp(), second: madeUp(), password: `${madeUp()} 'ü`, app: madeUp(), elsewhere: madeUp() }

test("after everything that can be done with it, killed twice in between, a value is in no file, log, error, process, environment, database or backup", async () => {
  mkdirSync(home)
  // Its own place, outside of what is searched.
  writeFileSync(`${home}.elsewhere`, values.elsewhere)
  let said = ""
  for (const part of ["first", "again", "last"]) {
    const child = Bun.spawn([process.execPath, join(import.meta.dir, "service.ts"), home, part], { stdin: new Blob([JSON.stringify(values)]), stdout: "pipe", stderr: "pipe", env: { PATH: process.env["PATH"]!, HOME: root } })
    const errors = new Response(child.stderr).text()
    let out = ""
    for await (const text of child.stdout.pipeThrough(new TextDecoderStream())) if ((out += text).includes("READY")) break
    const now = processes()
    expect(now).toContain("service.ts")
    child.kill("SIGKILL")
    await child.exited
    out += await errors
    if (!out.includes("READY")) throw new Error(`The stand-in for the service stopped early: ${out.slice(-3000)}`)
    expect(inText(now, values)).toEqual([])
    expect(inText(out, values)).toEqual([])
    writeFileSync(join(home, `log-${part}`), out)
    said += out
    if (part === "again") {
      // A backup, as on a server: a whole copy of the database, and the locked file.
      const to = join(root, "backup")
      mkdirSync(to)
      for (const file of forBackup) {
        if (!file.endsWith(".db")) copyFileSync(join(home, "vault", file), join(to, file))
        else { const db = new Database(join(home, "vault", file)); db.query("VACUUM INTO ?").run(join(to, file)); db.close() }
      }
      expect(inFolder(to, values)).toEqual([])
      const key = privateFile(join(home, "vault")), other = await openVault({ folder: to, key: privateFile(to), given: null, inside: [] })
      expect(other.status()).toMatchObject({ state: "wrong_key", secrets: 0 })
      expect(other.record({ limit: 1000 }).uses.length).toBeGreaterThan(5)
      other.close()
      // The same file with its key has them all, so the search is made in the right place.
      copyFileSync(join(to, "vault.sealed"), join(root, "copy"))
      expect(await key.read()).toHaveLength(32)
    }
    expect(inFolder(home, values)).toEqual([])
  }
  // It did use them, and what the rude service repeated is hidden and not lost.
  expect(said).toContain("[hidden]")
  expect(said).toContain("LINEAR is stored")
  expect(said).toContain('"x-given"')
  expect(readFileSync(join(home, "environment"), "utf8")).toContain("PATH=")
}, 60_000)

test("the search finds a value in each of its forms", () => {
  const folder = mkdtempSync(join(root, "search-"))
  for (const [i, form] of forms(values.key).entries()) {
    writeFileSync(join(folder, "a"), `before ${form} after`, "latin1")
    expect([i, inFolder(folder, values)]).toEqual([i, ["a: key"]])
  }
  writeFileSync(join(folder, "a"), Buffer.from(`robot:${values.key}`).toString("base64"))
  expect(inFolder(folder, values)).toEqual(["a: key"])
})
