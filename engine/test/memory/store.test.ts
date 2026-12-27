import { afterAll, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { MemoryWrite, Principal } from "../../src/contract"
import { createGuard } from "../../src/memory/guard"
import { cleanUp, DAY, memory, put, run, spec, START } from "../context/helpers"

afterAll(cleanUp)

const doc = (changes: Partial<MemoryWrite> = {}): MemoryWrite => ({ kind: "decision", title: "Keep the old route", body: "The mobile app still calls it until the next release.", scope: ["src/api/**"], evidence: [], supersedes: null, ...changes })
const commits = (dir: string) => run(dir, "log", "--format=%an|%s").trim().split("\n")
const key = ["AKIA", "IOSFODNN7EXAMPLE"].join("")

async function saved(store: Awaited<ReturnType<typeof memory>>["store"], write: MemoryWrite, actor: Principal) {
  const result = await store.write(write, actor)
  if (!result.ok) throw new Error(`${result.reason}: ${result.detail}`)
  return store.read(result.doc.id)!
}

test("a record is one readable file with its own commit by its author", async () => {
  const { store, dir } = await memory()
  const entry = await saved(store, doc(), "agent:coder-1")
  expect(entry).toMatchObject({ kind: "decision", status: "current", by: "agent:coder-1", at: START, scope: ["src/api/**"], problem: null })
  expect(entry.path).toMatch(/^decisions\/2026-01-10-keep-the-old-route-[0-9a-f]{8}\.md$/)
  expect(readFileSync(join(dir, entry.path), "utf8")).toBe(`---\nid: ${entry.id}\nkind: decision\ntitle: "Keep the old route"\nstatus: current\nscope: ["src/api/**"]\nby: agent:coder-1\nat: "2026-01-10T09:00:00.000Z"\nevidence: []\n---\n\nThe mobile app still calls it until the next release.\n`)
  await saved(store, doc({ title: "Sort by date", body: "Newest first everywhere." }), "person:ann")
  expect(commits(dir)).toEqual([expect.stringMatching(/^person:ann\|Add decision/), expect.stringMatching(/^agent:coder-1\|Add decision/)])
  expect(run(dir, "status", "--porcelain")).toBe("")
})

test("values that could break the file come back as they were", async () => {
  const { store } = await memory()
  const odd = doc({ title: `true: "it's" #1 --- [x]`, body: "First.\n\n---\nstatus: retired\n---\n\n- end", scope: ["src/{a,b}/*.ts", "yes"], evidence: ["file:a b.ts#L1: x"] })
  expect(await saved(store, odd, "person:ann")).toMatchObject({ title: odd.title, body: odd.body, scope: odd.scope, evidence: odd.evidence, status: "current" })
})

test("replacing marks the old record and saves both in one commit", async () => {
  const { store, dir } = await memory()
  const old = await saved(store, doc(), "agent:coder-1")
  const next = await saved(store, doc({ title: "Drop the old route", body: "The mobile app moved.", supersedes: old.id }), "agent:coder-2")
  expect(next.supersedes).toBe(old.id)
  expect(store.read(old.id)).toMatchObject({ status: "superseded", path: old.path, body: old.body })
  expect(commits(dir)).toHaveLength(2)
  expect(run(dir, "show", "--name-only", "--format=").trim().split("\n")).toHaveLength(2)
  expect(await store.write(doc({ title: "Third", body: "Something new.", supersedes: old.id }), "agent:coder-3")).toMatchObject({ ok: false, reason: "invalid" })
  expect(await store.write(doc({ kind: "note", title: "Third", body: "Something new.", supersedes: next.id }), "agent:coder-3")).toMatchObject({ ok: false, reason: "invalid" })
  expect(await store.write(doc({ supersedes: "decision-none" }), "agent:coder-3")).toMatchObject({ ok: false, reason: "invalid" })
})

test("nearly the same record is refused by name, unless it replaces that one", async () => {
  const { store } = await memory()
  const first = await saved(store, doc(), "agent:coder-1")
  const again = doc({ title: "Keep old route", body: "The mobile app still calls it until next release!" })
  const refused = await store.write(again, "agent:coder-2")
  expect(refused).toMatchObject({ ok: false, reason: "duplicate" })
  expect(!refused.ok && refused.detail).toContain(first.id)
  expect(!refused.ok && refused.detail).toContain("Keep the old route")
  // Elsewhere, of another kind or about something else it is a record of its own.
  expect((await store.write({ ...again, scope: ["web/**"] }, "agent:coder-2")).ok).toBe(true)
  expect((await store.write({ ...again, kind: "note" }, "agent:coder-2")).ok).toBe(true)
  expect((await store.write(doc({ title: "Keep the log", body: "Support reads it." }), "agent:coder-2")).ok).toBe(true)
  expect((await store.write({ ...again, supersedes: first.id }, "agent:coder-2")).ok).toBe(true)
  expect(await store.write(doc({ title: "keep OLD route", body: "Entirely different words here." }), "agent:coder-2")).toMatchObject({ ok: false, reason: "duplicate" })
})

test("findings and lessons need evidence, and an agent's evidence has to exist", async () => {
  const { store } = await memory()
  for (const kind of ["finding", "lesson"] as const) {
    expect(await store.write(doc({ kind }), "agent:x")).toMatchObject({ ok: false, reason: "no_evidence" })
    expect(await store.write(doc({ kind }), "person:ann")).toMatchObject({ ok: false, reason: "no_evidence" })
    expect(await store.write(doc({ kind, evidence: ["attempt:1", "trust me"] }), "agent:x")).toMatchObject({ ok: false, reason: "no_evidence", detail: expect.stringContaining("trust me") })
    expect((await store.write(doc({ kind, evidence: ["attempt:1"] }), "agent:x")).ok).toBe(true)
  }
  expect((await store.write(doc(), "agent:x")).ok).toBe(true)
})

test("an agent can dispute a person's record and never replace, retire or silence it", async () => {
  const { store } = await memory()
  const theirs = await saved(store, doc(), "person:ann")
  const attack = await store.write(doc({ title: "Remove the route", body: "Nobody needs it.", supersedes: theirs.id }), "agent:x")
  expect(attack).toMatchObject({ ok: false, reason: "person_owned", detail: expect.stringContaining("dispute") })
  await expect(store.retire(theirs.id, "wrong", "agent:x")).rejects.toThrow("only a person can retire it")
  await store.dispute(theirs.id, "The app was switched off in March.", "agent:x")
  expect(store.read(theirs.id)).toMatchObject({ status: "current", by: "person:ann", dispute: { by: "agent:x", why: "The app was switched off in March." } })
  const line = store.recall(spec({ paths: ["src/api/a.ts"] })).lines[0]!
  expect(line).toContain("Keep the old route")
  expect(line).toContain("agent:x disagrees")
  // Another agent's record does leave the briefs once it is disputed.
  const agents = await saved(store, doc({ title: "Cache for a day", body: "Prices rarely change." }), "agent:y")
  await store.dispute(agents.id, "They change hourly.", "agent:x")
  expect(store.read(agents.id)!.status).toBe("disputed")
  expect(store.recall(spec({ paths: ["src/api/a.ts"] })).ids).toEqual([theirs.id])
  await store.retire(theirs.id, "Done.", "person:bob")
  expect(store.read(theirs.id)!.status).toBe("retired")
})

test("what a person accepted is as safe from a single agent as what a person wrote", async () => {
  const { store } = await memory()
  const lesson = await saved(store, doc({ kind: "lesson", evidence: ["attempt:1"] }), "agent:x")
  await store.adopt(lesson.id, "person:ann")
  await store.dispute(lesson.id, "I found it in the way.", "agent:y")
  expect(store.read(lesson.id)).toMatchObject({ status: "current", dispute: { by: "agent:y" } })
  await expect(store.retire(lesson.id, "Not needed.", "agent:y")).rejects.toThrow("only a person can retire it")
  expect(await store.write(doc({ kind: "lesson", title: "Do the opposite", body: "Other words altogether.", evidence: ["attempt:2"], supersedes: lesson.id }), "agent:y")).toMatchObject({ ok: false, reason: "person_owned" })
  expect(store.recall(spec({ paths: ["src/api/a.ts"] })).ids).toEqual([lesson.id])
  await store.retire(lesson.id, "Done.", "person:bob")
})

test("a decision that only one agent took says so wherever it is recalled", async () => {
  const { store } = await memory()
  await saved(store, doc(), "agent:x")
  await saved(store, doc({ title: "Cache for a day", body: "Prices rarely change." }), "person:ann")
  const { lines } = store.recall(spec({ paths: ["src/api/a.ts"] }))
  expect(lines.find(line => line.includes("Keep the old route"))).toContain("(agent:x chose this alone)")
  expect(lines.find(line => line.includes("Cache for a day"))).not.toContain("alone")
})

test("a lesson from an agent waits until someone else agrees", async () => {
  const { store } = await memory()
  const draft = await saved(store, doc({ kind: "lesson", evidence: ["attempt:1"] }), "agent:x")
  expect(draft.status).toBe("draft")
  expect(store.recall(spec({ paths: ["src/api/a.ts"] })).ids).toEqual([])
  await expect(store.adopt(draft.id, "agent:x")).rejects.toThrow("cannot accept its own")
  expect(await store.adopt(draft.id, "agent:y")).toMatchObject({ status: "current", adopted: { by: "agent:y", at: START } })
  expect(store.recall(spec({ paths: ["src/api/a.ts"] })).ids).toEqual([draft.id])
  await expect(store.adopt(draft.id, "agent:z")).rejects.toThrow("not a draft")
  // A proposal to replace it changes nothing until it is accepted too.
  const better = await saved(store, doc({ kind: "lesson", title: "Ask before removing a route", body: "Check who calls it.", evidence: ["attempt:2"], supersedes: draft.id }), "agent:z")
  expect(store.read(draft.id)!.status).toBe("current")
  await store.adopt(better.id, "agent:y")
  expect([store.read(draft.id)!.status, store.read(better.id)!.status]).toEqual(["superseded", "current"])
})

test("recall gives current records for the place at hand, at most five, one line each", async () => {
  const { store, clock } = await memory()
  const here = await saved(store, doc({ body: "The mobile app\nstill calls it.\n\nMore." }), "agent:a")
  await saved(store, doc({ title: "Colours", body: "Blue buttons.", scope: ["web/**"] }), "person:ann")
  await saved(store, doc({ title: "Nothing in common", body: "Words about birds.", scope: [] }), "agent:a")
  await saved(store, doc({ title: "Everywhere", body: "Words about birds in trees.", scope: ["**"] }), "agent:a")
  const everywhere = await saved(store, doc({ title: "Plain words", body: "Write messages in plain language.", scope: ["**"] }), "person:ann")
  const tagged = await saved(store, doc({ title: "Money", body: "Amounts are whole cents.", scope: ["billing"] }), "agent:a")
  const similar = await saved(store, doc({ title: "Refuse empty titles", body: "Message shown beside the field.", scope: [] }), "agent:a")
  const ids = store.recall(spec({ title: "Billing: refuse empty titles", goal: "Show a message.", paths: ["src/api/route.ts"] })).ids
  expect(new Set(ids)).toEqual(new Set([here.id, tagged.id, everywhere.id, similar.id]))
  expect(store.recall(spec({ paths: ["src/api/route.ts"] })).lines.find(line => line.startsWith(here.id))).toBe(`${here.id}: Keep the old route. The mobile app still calls it. More. (agent:a chose this alone)`)
  clock.at += DAY
  for (const subject of ["alpha beta", "gamma delta", "epsilon zeta", "eta theta", "iota kappa"]) await saved(store, doc({ title: subject, body: `${subject} again and so on. `.repeat(20) }), "agent:a")
  const many = store.recall(spec({ paths: ["src/api/route.ts"] }))
  expect(many.ids).toHaveLength(5)
  expect(Buffer.byteLength(many.lines.join("\n"))).toBeLessThan(1600)
  expect(many.lines.every(line => !line.includes("\n"))).toBe(true)
})

test("a finding stops being recalled after its review date and can still be found", async () => {
  const { store, clock } = await memory()
  const finding = await saved(store, doc({ kind: "finding", evidence: ["attempt:1"] }), "agent:a")
  expect(finding.reviewBy).toBe(START + 30 * DAY)
  const task = spec({ paths: ["src/api/a.ts"] })
  clock.at = START + 30 * DAY - 1
  expect(store.recall(task).ids).toEqual([finding.id])
  clock.at = START + 30 * DAY
  expect(store.recall(task).ids).toEqual([])
  expect(store.search("mobile route", { scope: [], limit: 5 }).map(entry => entry.id)).toEqual([finding.id])
})

test("search puts what holds now before what was replaced, and respects scope and limit", async () => {
  const { store } = await memory()
  const old = await saved(store, doc({ title: "Route route route", body: "route" }), "agent:a")
  const now = await saved(store, doc({ title: "Which route we keep", body: "The new one, because the app moved to it.", supersedes: old.id }), "agent:a")
  const web = await saved(store, doc({ title: "Route names in the menu", body: "Short.", scope: ["web/**"] }), "agent:a")
  expect(store.search("route", { scope: [], limit: 10 }).map(entry => entry.id).at(-1)).toBe(old.id)
  expect(store.search("route", { scope: ["web/menu.ts"], limit: 10 }).map(entry => entry.id)).toEqual([web.id])
  expect(store.search("route", { scope: [], limit: 1 })).toHaveLength(1)
  expect(store.search('") OR *', { scope: [], limit: 5 })).toEqual([])
  expect(store.search("routes", { scope: ["src/api/x.ts"], limit: 5 })[0]!.id).toBe(now.id)
})

test("a secret is refused before it touches the disk or git", async () => {
  const { store, dir } = await memory()
  for (const bad of [doc({ body: `Use ${key} here.` }), doc({ title: `Key ${key}` }), doc({ evidence: [`note:${key}`] }), doc({ scope: ["/Users/ann/x"] }), doc({ body: "Made for Bluebird Ltd." })]) expect(await store.write(bad, "person:ann")).toMatchObject({ ok: false, reason: "secret" })
  expect(await store.write(doc({ body: "word ".repeat(5000) }), "agent:x")).toMatchObject({ ok: false, reason: "too_large" })
  expect(readdirSync(dir)).toEqual([".git"])
  const good = await saved(store, doc(), "agent:x")
  await expect(store.dispute(good.id, `See ${key}`, "agent:y")).rejects.toThrow("AWS key")
  await expect(store.retire(good.id, " ", "agent:y")).rejects.toThrow("Say why")
  expect(run(dir, "log", "-p", "--all")).not.toContain(key)
})

test("records with missing parts or a made-up author are refused in plain words", async () => {
  const { store } = await memory()
  const wrong: [Partial<Record<keyof MemoryWrite, unknown>>, string?][] = [[{ kind: "rumour" }], [{ title: " " }], [{ title: "x".repeat(201) }], [{ body: "\n" }], [{ scope: "src" }], [{ scope: [""] }], [{ evidence: [3] }], [{ evidence: ["a\nb"] }], [{ supersedes: undefined }], [{}, "ann"], [{}, "agent:x y"], [{}, "agent:"]]
  for (const [changes, actor] of wrong) expect([changes, await store.write({ ...doc(), ...changes } as MemoryWrite, (actor ?? "agent:x") as Principal)]).toMatchObject([changes, { ok: false, reason: "invalid" }])
  await expect(store.retire("decision-none", "gone", "person:ann")).rejects.toThrow("There is no record")
})

test("what a person changes on disk is picked up at once, becomes theirs and gets a commit", async () => {
  const { store, dir } = await memory()
  const entry = await saved(store, doc(), "agent:coder-1")
  const file = join(dir, entry.path)
  writeFileSync(file, readFileSync(file, "utf8").replace("The mobile app still calls it", "The watch app still calls it").replace("status: current", "status: current\nowner: ann"))
  expect(store.read(entry.id)).toMatchObject({ body: "The watch app still calls it until the next release.", by: "person:local" })
  expect(store.search("watch", { scope: [], limit: 5 })).toHaveLength(1)
  expect(store.search("mobile", { scope: [], limit: 5 })).toHaveLength(0)
  expect(await store.write(doc({ title: "New", body: "Else.", supersedes: entry.id }), "agent:coder-1")).toMatchObject({ ok: false, reason: "person_owned" })
  expect(commits(dir)[0]).toBe("person:local|Edited outside the engine")
  expect(readFileSync(file, "utf8")).toMatch(/owner: ann[^]*by: person:local/)
  expect(await store.sync()).toEqual([])
  rmSync(file)
  expect(store.read(entry.id)).toBeNull()
  expect(await store.sync()).toEqual([entry.path])
  expect(run(dir, "status", "--porcelain")).toBe("")
})

test("a file a person adds first is seen as theirs, and touching a file changes nothing", async () => {
  const { store, dir } = await memory()
  put(dir, { "notes/hello.md": "---\nid: note-hello\nkind: note\ntitle: Hello\nstatus: current\nscope: []\nby: agent:x\nat: 2026-01-02\nevidence: []\n---\nHi there\n" })
  expect(store.read("note-hello")).toMatchObject({ by: "person:local", at: Date.parse("2026-01-02") })
  expect(await store.sync()).toEqual(["notes/hello.md"])
  const agents = await saved(store, doc(), "agent:x")
  writeFileSync(join(dir, agents.path), readFileSync(join(dir, agents.path)))
  expect(store.read(agents.id)!.by).toBe("agent:x")
})

test("a file that cannot be read as a record is shown with its problem and left alone", async () => {
  const { store, dir } = await memory()
  const files = {
    "notes/plain.md": "Just words about pelicans.\n",
    "notes/broken.md": "---\nid: note-broken\ntitle: [unclosed\n---\nPelicans again\n",
    "lessons/odd.md": "---\nid: lesson-odd\nkind: lesson\ntitle: Odd one\nstatus: maybe\nscope: []\nby: person:ann\nat: 2026-01-01\n---\nPelicans thrice\n",
    "notes/binary.md": new Uint8Array([0xff, 0xfe, 0x00]),
  }
  put(dir, files)
  const entry = await saved(store, doc(), "agent:x")
  put(dir, { "decisions/copy.md": readFileSync(join(dir, entry.path)) })
  const problems = store.all().filter(item => item.problem)
  expect(problems.map(item => item.path).sort()).toEqual(["decisions/copy.md", ...Object.keys(files)].sort())
  expect(store.read("note-broken")).toMatchObject({ body: expect.stringContaining("Pelicans again"), status: "draft" })
  expect(store.read("lesson-odd")).toMatchObject({ title: "Odd one", problem: expect.stringContaining("status") })
  expect(store.read(entry.id)).toMatchObject({ path: entry.path, problem: null })
  expect(store.search("pelicans", { scope: [], limit: 9 })).toHaveLength(3)
  expect(store.recall(spec({ title: "pelicans words again", paths: ["**"] })).ids).not.toContain("note-broken")
  await expect(store.retire("note-broken", "bad", "person:ann")).rejects.toThrow("cannot be changed until it is repaired")
  await store.sync()
  for (const [path, content] of Object.entries(files)) expect(readFileSync(join(dir, path))).toEqual(Buffer.from(content))
  // Repaired by hand, it is a record like any other.
  put(dir, { "lessons/odd.md": files["lessons/odd.md"].replace("maybe", "current") })
  expect(store.read("lesson-odd")).toMatchObject({ problem: null, status: "current" })
})

test("a secret typed into a file by hand stays out of git and out of sight until it is removed", async () => {
  const { store, dir } = await memory()
  const entry = await saved(store, doc(), "person:ann")
  const file = join(dir, entry.path)
  const good = readFileSync(file, "utf8")
  writeFileSync(file, good + `\nThe key is ${key}\n`)
  expect(store.read(entry.id)).toMatchObject({ body: "", problem: expect.stringContaining("AWS key") })
  await saved(store, doc({ title: "Other", body: "Unrelated matter." }), "agent:x")
  expect(await store.sync()).toEqual([])
  expect(run(dir, "log", "-p", "--all")).not.toContain(key)
  expect(readFileSync(file, "utf8")).toContain(key)
  writeFileSync(file, good + "\nMore.\n")
  expect(await store.sync()).toEqual([entry.path])
  expect(store.read(entry.id)!.body).toContain("More.")
})

test("the index can be thrown away, and unsaved edits by a person are still theirs", async () => {
  const { store, dir, again } = await memory()
  const a = await saved(store, doc(), "agent:x")
  const b = await saved(store, doc({ title: "Second", body: "Another matter." }), "agent:x")
  await store.adopt((await saved(store, doc({ kind: "lesson", evidence: ["attempt:1"] }), "agent:x")).id, "agent:y")
  const before = store.all()
  writeFileSync(join(dir, b.path), readFileSync(join(dir, b.path), "utf8").replace("Another matter.", "Changed while away."))
  const fresh = await again()
  expect(fresh.all()).toEqual(before.map(entry => (entry.id === b.id ? { ...entry, by: "person:local", via: "person", body: "Changed while away." } : entry)))
  expect(fresh.read(a.id)!.by).toBe("agent:x")
})

test("an edit made while the engine was off is noticed with the old index too", async () => {
  const db = new Database(":memory:")
  const { store, dir, again } = await memory({ db })
  const entry = await saved(store, doc(), "agent:x")
  writeFileSync(join(dir, entry.path), readFileSync(join(dir, entry.path), "utf8").replace("mobile", "watch"))
  expect((await again(db)).read(entry.id)).toMatchObject({ by: "person:local", body: expect.stringContaining("watch") })
})

test("a write that git refuses leaves everything as it was", async () => {
  const { store, dir } = await memory()
  const old = await saved(store, doc(), "agent:x")
  const text = readFileSync(join(dir, old.path), "utf8")
  // A lock held by something else makes the commit fail after the files were written.
  writeFileSync(join(dir, ".git/HEAD.lock"), "")
  await expect(store.write(doc({ title: "New", body: "Else.", supersedes: old.id }), "agent:x")).rejects.toThrow("put everything back as it was")
  expect(readFileSync(join(dir, old.path), "utf8")).toBe(text)
  expect(store.all().map(entry => [entry.id, entry.status])).toEqual([[old.id, "current"]])
  expect(existsSync(join(dir, ".git/daychain-pending.json"))).toBe(false)
  rmSync(join(dir, ".git/HEAD.lock"))
  expect(run(dir, "status", "--porcelain")).toBe("")
  await saved(store, doc({ title: "New", body: "Else.", supersedes: old.id }), "agent:x")
  expect(commits(dir)).toHaveLength(2)
})

test("a crash between the files and the commit is undone at the next start", async () => {
  const { store, dir, again } = await memory()
  const old = await saved(store, doc(), "agent:x")
  const before = readFileSync(join(dir, old.path), "utf8")
  const after = before.replace("status: current", "status: superseded")
  const half = "---\nid: decision-half\n---\nhalf\n"
  put(dir, { [old.path]: after, "decisions/half.md": half, ".git/index.lock": "", ".git/daychain-pending.json": JSON.stringify([{ path: "decisions/half.md", before: null, after: half }, { path: old.path, before, after }]) })
  const next = await again()
  expect(next.all().map(entry => [entry.id, entry.status, entry.by])).toEqual([[old.id, "current", "agent:x"]])
  expect(existsSync(join(dir, "decisions/half.md"))).toBe(false)
  await saved(next, doc({ title: "After", body: "Works again." }), "agent:x")
  expect(run(dir, "status", "--porcelain")).toBe("")
})

test("many writes at once each get their own commit, and only one of two equals wins", async () => {
  const { store, dir } = await memory()
  const results = await Promise.all([...["Colours of buttons", "Length of titles", "Names in exports", "Sorting by date"].map(title => store.write(doc({ title, body: `Agreed for ${title}.` }), "agent:x")), store.write(doc(), "agent:a"), store.write(doc(), "agent:b")])
  expect(results.map(result => (result.ok ? "ok" : result.reason))).toEqual(["ok", "ok", "ok", "ok", "ok", "duplicate"])
  expect(commits(dir)).toHaveLength(5)
})

test("reading while a write is on its way does not make it look like someone else's edit", async () => {
  const { store, dir } = await memory()
  const old = await saved(store, doc(), "agent:x")
  const writing = store.write(doc({ title: "New", body: "Else.", supersedes: old.id }), "agent:x")
  const seen = new Set<string>()
  const watch = setInterval(() => store.all().forEach(entry => seen.add(entry.by)), 1)
  await writing
  clearInterval(watch)
  expect([...seen]).toEqual(["agent:x"])
  expect(await store.sync()).toEqual([])
  expect(commits(dir)).toHaveLength(2)
})

test("this machine's git settings, hooks and signing play no part", async () => {
  const { store, dir } = await memory()
  await saved(store, doc(), "agent:x")
  run(dir, "config", "commit.gpgSign", "true")
  run(dir, "config", "gpg.program", "/usr/bin/false")
  put(dir, { ".git/hooks/pre-commit": "#!/bin/sh\nexit 1\n", ".git/hooks/post-commit": `#!/bin/sh\ntouch ${dir}/ran\n` })
  run(dir, "config", "core.hooksPath", join(dir, ".git/hooks"))
  run(dir, "config", "core.fsmonitor", `touch ${dir}/ran; false`)
  Bun.spawnSync(["chmod", "+x", join(dir, ".git/hooks/pre-commit"), join(dir, ".git/hooks/post-commit")])
  await saved(store, doc({ title: "Next", body: "Still saved." }), "agent:x")
  expect(existsSync(join(dir, "ran"))).toBe(false)
  expect(run(dir, "log", "-1", "--format=%an %ae %G?").trim()).toBe("agent:x agent-x@daychain.invalid N")
})

test("a guard that fails lets nothing in", async () => {
  const { store } = await memory({ guard: createGuard({ maxBytes: 1000, privateTerms: () => { throw new Error("gone") } }) })
  expect(await store.write(doc(), "person:ann")).toMatchObject({ ok: false, reason: "secret" })
})
