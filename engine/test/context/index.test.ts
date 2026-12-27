import { afterAll, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { existsSync, rmSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { createIndex } from "../../src/context/index"
import { cleanUp, folder, put, repository, run } from "./helpers"

afterAll(cleanUp)

const FILES = {
  "src/session.ts": "// Keeps people signed in.\nexport function createUserSession(name: string) {\n  return { name }\n}\n\nexport const other = 1\n",
  "src/report.ts": "export function report() {\n  return 'the session of a user is mentioned here'\n}\n",
  "docs/guide.md": "# Guide\nHello.\n\n## Signing in\nA session lasts a day.\n\n## Exports\nAs CSV.\n",
}

async function indexed(files: Record<string, string | Uint8Array> = FILES) {
  const db = new Database(":memory:")
  const repo = repository(files)
  const index = createIndex(db)
  return { db, repo, index, ...(await index.build(repo.dir, "HEAD")) }
}

test("finds a name, a file and a section, and each ref opens what it names", async () => {
  const { index, revision } = await indexed()
  const hits = index.search(revision, "create user session")
  expect(hits[0]).toMatchObject({ ref: "symbol:src/session.ts#createUserSession", kind: "symbol", hint: "L2: export function createUserSession(name: string)" })
  expect(hits.map(hit => hit.ref)).toContain("file:src/session.ts")
  expect(index.search(revision, "createUserSession")[0]!.ref).toBe("symbol:src/session.ts#createUserSession")
  expect(index.search(revision, "how long does a session last", { kinds: ["doc"] })[0]).toMatchObject({ ref: "doc:docs/guide.md#signing-in", hint: "L5: A session lasts a day." })
  for (const hit of hits) {
    const loaded = index.load(revision, hit.ref)
    expect(loaded.ok && Buffer.byteLength(loaded.text)).toBe(hit.bytes)
  }
  expect(index.load(revision, "symbol:src/session.ts#createUserSession")).toMatchObject({ text: "export function createUserSession(name: string) {\n  return { name }\n}\n", from: 2, to: 4 })
  expect(index.load(revision, "doc:docs/guide.md#signing-in")).toMatchObject({ text: "## Signing in\nA session lasts a day.\n\n", more: null })
})

test("a file is found by its name, also when it cannot be read as text", async () => {
  const { index, revision } = await indexed({ ...FILES, "assets/logo-large.png": new Uint8Array([1, 0, 2]), "bun.lock": "session session session", "data/huge.json": "session ".repeat(70_000) })
  expect(index.search(revision, "logo large")[0]).toMatchObject({ ref: "file:assets/logo-large.png", bytes: 3 })
  expect(index.search(revision, "src/report.ts")[0]!.ref).toBe("file:src/report.ts")
  expect(index.search(revision, "session", { limit: 50 }).map(hit => hit.ref)).not.toContain("file:bun.lock")
  expect(index.load(revision, "file:assets/logo-large.png")).toMatchObject({ ok: false })
  expect(index.files(revision).find(file => file.path === "bun.lock")).toMatchObject({ readable: false, bytes: 23 })
  expect(index.files(revision).find(file => file.path === "data/huge.json")).toMatchObject({ readable: false, bytes: 560_000 })
})

test("kinds, limit and folders narrow a search", async () => {
  const { index, revision } = await indexed()
  expect(new Set(index.search(revision, "session", { kinds: ["doc"] }).map(hit => hit.kind))).toEqual(new Set(["doc"]))
  expect(new Set(index.search(revision, "user session", { kinds: ["symbol"] }).map(hit => hit.kind))).toEqual(new Set(["symbol"]))
  expect(index.search(revision, "session", { limit: 1 })).toHaveLength(1)
  expect(index.search(revision, "session", { within: ["docs/**"] }).every(hit => hit.ref.startsWith("doc:docs/"))).toBe(true)
  expect(index.search(revision, "the of and")).toEqual([])
  expect(index.search(revision, `" OR zebra:* NEAR(`)).toEqual([])
})

test("a narrow search is not crowded out by better matches elsewhere", async () => {
  const many = Object.fromEntries(Array.from({ length: 320 }, (_, i) => [`src/f${i}.ts`, `session session session ${i}\n`]))
  const { index, revision } = await indexed({ ...many, "docs/long.md": `# Other\n${"words ".repeat(400)} session\n` })
  expect(index.search(revision, "session", { within: ["docs/**"] })).toHaveLength(1)
})

test("a second revision reads only what changed, and the first still answers as before", async () => {
  const { index, repo, revision, read } = await indexed()
  expect(read).toBe(3)
  const next = await index.build(repo.dir, repo.commit({ "src/report.ts": "export const replaced = 1\n", "docs/guide.md": null }))
  expect(next).toMatchObject({ files: 2, read: 1 })
  expect(await index.build(repo.dir, next.revision)).toMatchObject({ files: 2, read: 0 })
  expect(index.text(next.revision, "src/report.ts")).toBe("export const replaced = 1\n")
  expect(index.text(revision, "src/report.ts")).toContain("the session of a user")
  expect(index.search(next.revision, "lasts a day")).toEqual([])
  expect(index.search(revision, "lasts a day")).toHaveLength(1)
})

test("a renamed file keeps its content and gets its new name", async () => {
  const { index, repo } = await indexed()
  const next = await index.build(repo.dir, repo.commit({ "src/session.ts": null, "src/account.ts": FILES["src/session.ts"] }))
  expect(next.read).toBe(0)
  expect(index.search(next.revision, "createUserSession")[0]!.ref).toBe("symbol:src/account.ts#createUserSession")
})

test("the same content under another extension gets the outline of that extension", async () => {
  const { index, revision } = await indexed({ "a.txt": "# Title\n", "b.md": "# Title\n" })
  expect(index.outline(revision, "a.txt")).toEqual([])
  expect(index.outline(revision, "b.md")).toHaveLength(1)
})

test("pruning forgets a revision and only the content nobody else has", async () => {
  const { index, repo, revision, db } = await indexed()
  const next = await index.build(repo.dir, repo.commit({ "src/report.ts": null }))
  index.prune([next.revision])
  expect(() => index.search(revision, "session")).toThrow("has not been indexed")
  expect(index.search(next.revision, "createUserSession")).not.toEqual([])
  expect(db.query("SELECT count(*) AS n FROM ctx_blob").get()).toEqual({ n: 2 })
  expect((await index.build(repo.dir, revision)).read).toBe(1)
})

test("pruning during a build does not lose what the build has read", async () => {
  const { index, repo } = await indexed()
  const building = index.build(repo.dir, repo.commit({ "src/new.ts": "export const fresh = 1\n", "new.lock": "known before the rest is read" }))
  const prune = setInterval(() => index.prune([]), 0)
  const { revision } = await building
  clearInterval(prune)
  expect((await index.build(repo.dir, revision)).files).toBe(5)
  expect(index.text(revision, "src/new.ts")).toContain("fresh")
})

test("a long file comes in pieces that together are the whole file", async () => {
  const text = Array.from({ length: 900 }, (_, i) => `line ${i} with an é`).join("\n") + "\n"
  const { index, revision } = await indexed({ "long.txt": text, "wide.txt": "é".repeat(9000) + "\nend\n" })
  let ref: string | null = "doc:long.txt"
  let all = ""
  while (ref) {
    const piece = index.load(revision, ref, 2000)
    if (!piece.ok) throw new Error(piece.reason)
    expect(Buffer.byteLength(piece.text)).toBeLessThanOrEqual(2000)
    all += piece.text
    ref = piece.more
  }
  expect(all).toBe(text)
  const wide = index.load(revision, "doc:wide.txt", 1001)
  expect(wide.ok && [Buffer.byteLength(wide.text), wide.text.includes("\uFFFD"), wide.more, wide.cut]).toEqual([1000, false, "doc:wide.txt#L2-L2", true])
  expect(index.load(revision, "doc:long.txt#L10-L12")).toMatchObject({ text: "line 9 with an é\nline 10 with an é\nline 11 with an é\n", from: 10, to: 12 })
})

test("a ref never reaches outside the committed files", async () => {
  const { index, repo } = await indexed()
  put(repo.dir, { "untracked.txt": "not committed" })
  symlinkSync("/etc/hosts", join(repo.dir, "hosts.txt"))
  run(repo.dir, "add", "hosts.txt")
  run(repo.dir, "commit", "-q", "-m", "link")
  const { revision } = await index.build(repo.dir, "HEAD")
  for (const ref of ["file:../../etc/hosts", "file:/etc/hosts", "file:untracked.txt", "doc:hosts.txt", "memory:x", "file:src/report.ts#nothing", "file:src/report.ts#L9-L3", "file:src/report.ts#L900", "nonsense"])
    expect([ref, index.load(revision, ref).ok]).toEqual([ref, false])
})

test("a revision is a revision and never an option for git", async () => {
  const { index, repo } = await indexed()
  await expect(index.build(repo.dir, "--output=/tmp/x")).rejects.toThrow("git rev-parse failed")
  await expect(index.build(repo.dir, "nope")).rejects.toThrow("git rev-parse failed")
})

test("the repository's own hooks and filters do not run", async () => {
  const { index, repo } = await indexed()
  const proof = join(folder(), "ran")
  run(repo.dir, "config", "core.fsmonitor", `touch ${proof}`)
  run(repo.dir, "config", "filter.x.smudge", `touch ${proof}`)
  run(repo.dir, "config", "diff.x.textconv", `touch ${proof}`)
  await index.build(repo.dir, repo.commit({ ".gitattributes": "* filter=x diff=x\n", "src/z.ts": "z\n" }))
  // The commit above may have used the hook; only what the index does counts.
  rmSync(proof, { force: true })
  await createIndex(new Database(":memory:")).build(repo.dir, "HEAD")
  expect(existsSync(proof)).toBe(false)
})

test("an index made by an older version is rebuilt instead of trusted", async () => {
  const { db, repo, revision } = await indexed()
  db.run("UPDATE ctx_meta SET version = 0")
  const index = createIndex(db)
  expect(() => index.files(revision)).toThrow("has not been indexed")
  expect((await index.build(repo.dir, revision)).read).toBe(3)
})
